/**
 * Device (OS) calendar source — reads/writes EventKit / CalendarContract
 * via `@ebarooni/capacitor-calendar`. No network. No event payload storage.
 */

import type { CalendarEvent } from '../../types';
import type {
  CalendarSource,
  CalendarSourceInfo,
  RecurrenceEditScope,
} from '../types';
import { nativeIdFromDeviceCalendarId, toDeviceCalendarId } from '../types';
import {
  dedupeDeviceEvents,
  mapNativeCalendar,
  mapNativeEventToBeacon,
  mutationToNativeTimes,
  parseBeaconDeviceEventId,
  recurrenceFromMutation,
} from './map-event';
import {
  deviceCalendarNativeBridge,
  type DeviceAccessStatus,
  type DeviceCalendarNativeBridge,
} from './native-bridge';
import {
  loadDeviceCalendarSettings,
  type DeviceCalendarSettings,
} from './settings';
import { masterTimesForSeriesAllEdit, SERIES_ALL_SPAN } from './series-all';

export const DEVICE_CALENDAR_SOURCE_ID = 'device';

function scopeToSpan(scope: RecurrenceEditScope | undefined, isSeries: boolean): 0 | 1 {
  if (!isSeries) return 0;
  // `all` uses SERIES_ALL_SPAN on the master (see update/delete). Only
  // thisAndFuture maps here for occurrence-targeted edits.
  if (scope === 'thisAndFuture') return 1;
  // Default for series without an explicit scope must not silently rewrite the series.
  if (!scope) {
    throw new Error('recurrence_scope_required');
  }
  return 0;
}

/** Resolve the native id to mutate for a given recurrence scope. */
function nativeTargetId(
  nativeEventId: string,
  scope: RecurrenceEditScope | undefined,
  seriesMasterId?: string,
): string {
  if (scope === 'all' && seriesMasterId) return seriesMasterId;
  return nativeEventId;
}

export function createDeviceCalendarSource(
  bridge: DeviceCalendarNativeBridge = deviceCalendarNativeBridge,
  loadSettings: () => Promise<DeviceCalendarSettings> = loadDeviceCalendarSettings,
): CalendarSource {
  return {
    id: DEVICE_CALENDAR_SOURCE_ID,
    kind: 'device',

    async listCalendars(): Promise<CalendarSourceInfo[]> {
      if (!bridge.isAvailable()) return [];
      const settings = await loadSettings();
      if (!settings.enabled) return [];
      const access = await bridge.checkAccess();
      if (access !== 'granted') return [];

      const native = await bridge.listCalendars();
      const selected = new Set(settings.selectedIds);
      return native
        .filter((cal) => selected.has(cal.id))
        .map((cal, index) => {
          const mapped = mapNativeCalendar(cal, index, settings.colorOverrides[cal.id]);
          return {
            id: mapped.id,
            name: mapped.name,
            color: mapped.color,
            sourceKind: 'device' as const,
            readOnly: mapped.readOnly,
            accountLabel: mapped.accountLabel,
          };
        });
    },

    async listEvents(range): Promise<CalendarEvent[]> {
      if (!bridge.isAvailable()) return [];
      const settings = await loadSettings();
      if (!settings.enabled || settings.selectedIds.length === 0) return [];
      const access = await bridge.checkAccess();
      if (access !== 'granted') return [];

      const nativeCals = await bridge.listCalendars();
      const selected = new Set(settings.selectedIds);
      const calByNativeId = new Map(
        nativeCals
          .filter((c) => selected.has(c.id))
          .map((c, index) => {
            const mapped = mapNativeCalendar(c, index, settings.colorOverrides[c.id]);
            return [c.id, mapped] as const;
          }),
      );
      if (calByNativeId.size === 0) return [];

      const nativeEvents = await bridge.listEvents({
        startMs: range.start.getTime(),
        endMs: range.end.getTime(),
        calendarIds: [...calByNativeId.keys()],
      });

      const events = nativeEvents.flatMap((ev) => {
        const cal = calByNativeId.get(ev.calendarId);
        if (!cal) return [];
        return [mapNativeEventToBeacon(ev, {
          id: cal.id,
          name: cal.name,
          color: cal.color,
          readOnly: cal.readOnly,
        })];
      });

      return dedupeDeviceEvents(events).sort((a, b) => a.start.localeCompare(b.start));
    },

    async createEvent(calendarId, data) {
      const nativeCalId = nativeIdFromDeviceCalendarId(calendarId);
      if (!nativeCalId) throw new Error('invalid_device_calendar');
      const access = await bridge.checkAccess();
      if (access !== 'granted') throw new Error('calendar_permission_denied');

      const cals = await bridge.listCalendars();
      const cal = cals.find((c) => c.id === nativeCalId);
      if (!cal) throw new Error('calendar_not_found');
      if (cal.readOnly) throw new Error('calendar_read_only');

      const times = mutationToNativeTimes(data);
      const recurrence = recurrenceFromMutation(data);
      const title = data.summary?.trim() || 'Event';
      const id = await bridge.createEvent({
        calendarId: nativeCalId,
        title,
        description: data.description,
        location: data.location,
        startMs: times.startMs,
        endMs: times.endMs,
        allDay: times.allDay,
        recurrence,
      });
      if (!id) return null;
      return mapNativeEventToBeacon(
        {
          id,
          calendarId: nativeCalId,
          title,
          description: data.description || null,
          location: data.location || null,
          startMs: times.startMs,
          endMs: times.endMs,
          seriesStartMs: times.startMs,
          allDay: times.allDay,
          timezone: null,
          isPartOfSeries: !!recurrence,
          masterId: id,
        },
        {
          id: toDeviceCalendarId(nativeCalId),
          name: cal.title,
          color: cal.color || '#3b82f6',
          readOnly: false,
        },
      );
    },

    async updateEvent(calendarId, eventId, data, options) {
      const nativeCalId = nativeIdFromDeviceCalendarId(calendarId);
      if (!nativeCalId) throw new Error('invalid_device_calendar');
      const parsed = parseBeaconDeviceEventId(eventId);
      const nativeEventId = parsed?.nativeEventId || eventId;
      const instanceStartMs = options?.instanceStartMs ?? parsed?.instanceStartMs;
      const targetId = nativeTargetId(nativeEventId, options?.scope, options?.seriesMasterId);

      const cals = await bridge.listCalendars();
      const cal = cals.find((c) => c.id === nativeCalId);
      if (cal?.readOnly) throw new Error('calendar_read_only');

      const times = mutationToNativeTimes(data);
      const recurrence = recurrenceFromMutation(data);

      // Recurring series: scope is mandatory so we never silently rewrite the series.
      const title = data.summary;
      if (options?.scope) {
        if (options.scope === 'all') {
          // iOS: .thisEvent on the master only edits/detaches the first
          // occurrence. Whole-series edits need .futureEvents on the master
          // (SERIES_ALL_SPAN). Android ignores span and updates the master row.
          // Never pass a mid-series instanceDate. Apply the occurrence's time
          // delta to seriesStartDate so DTSTART is not re-anchored to this day.
          if (typeof instanceStartMs !== 'number' || !Number.isFinite(instanceStartMs)) {
            throw new Error('instance_start_required_for_series_all');
          }
          const seriesStartMs = options.seriesStartMs;
          if (typeof seriesStartMs !== 'number' || !Number.isFinite(seriesStartMs)) {
            throw new Error('series_start_required_for_all_time_edit');
          }
          const masterTimes = masterTimesForSeriesAllEdit({
            seriesStartMs,
            instanceStartMs,
            newStartMs: times.startMs,
            newEndMs: times.endMs,
            allDay: times.allDay,
          });
          // Same-calendar edit only. Do not pass calendarId or attendees/alerts —
          // recreate-or-reassign paths drop guests and reminders the UI does not show.
          await bridge.modifyEvent({
            id: targetId,
            title,
            description: data.description,
            location: data.location,
            startMs: masterTimes.startMs,
            endMs: masterTimes.endMs,
            allDay: masterTimes.allDay,
            span: SERIES_ALL_SPAN,
            recurrence,
          });
          return;
        }
        const span = scopeToSpan(options.scope, true);
        await bridge.modifyEvent({
          id: nativeEventId,
          title,
          description: data.description,
          location: data.location,
          startMs: times.startMs,
          endMs: times.endMs,
          allDay: times.allDay,
          instanceStartMs,
          span,
          recurrence: options.scope === 'this' ? undefined : recurrence,
        });
        return;
      }

      // One-off event (or caller already confirmed it is not a series).
      await bridge.modifyEvent({
        id: nativeEventId,
        title,
        description: data.description,
        location: data.location,
        startMs: times.startMs,
        endMs: times.endMs,
        allDay: times.allDay,
        instanceStartMs,
        span: 0,
        recurrence,
      });
    },

    async deleteEvent(calendarId, eventId, options) {
      const nativeCalId = nativeIdFromDeviceCalendarId(calendarId);
      if (!nativeCalId) throw new Error('invalid_device_calendar');
      const parsed = parseBeaconDeviceEventId(eventId);
      const nativeEventId = parsed?.nativeEventId || eventId;
      const instanceStartMs = options?.instanceStartMs ?? parsed?.instanceStartMs;
      const targetId = nativeTargetId(nativeEventId, options?.scope, options?.seriesMasterId);

      const cals = await bridge.listCalendars();
      const cal = cals.find((c) => c.id === nativeCalId);
      if (cal?.readOnly) throw new Error('calendar_read_only');

      if (options?.scope === 'all') {
        // iOS: .futureEvents on the master (no instanceDate). Android:
        // THIS_AND_FUTURE without instanceDate deletes the master row.
        await bridge.deleteEvent({
          id: targetId,
          span: SERIES_ALL_SPAN,
        });
        return;
      }

      if (options?.scope === 'thisAndFuture') {
        await bridge.deleteEvent({
          id: nativeEventId,
          instanceStartMs,
          span: 1,
        });
        return;
      }

      // `this` or non-recurring — never expands to the whole series.
      await bridge.deleteEvent({
        id: nativeEventId,
        instanceStartMs,
        span: 0,
      });
    },

    subscribe(onChange) {
      if (!bridge.isAvailable()) return () => {};
      let stopped = false;
      let unsub: (() => void) | undefined;
      const start = Date.now() - 90 * 24 * 60 * 60 * 1000;
      const end = Date.now() + 365 * 24 * 60 * 60 * 1000;
      // Device calendars are opt-in. Do not open the OS calendar provider, or
      // start the change observer, until the user has enabled them and granted
      // full access. A launch-time watch queries the provider on the Capacitor
      // thread and stalls the first keyboard resize on a fresh install.
      void (async () => {
        const settings = await loadSettings();
        if (stopped || !settings.enabled) return;
        const access = await bridge.checkAccess();
        if (stopped || access !== 'granted') return;
        const fn = await bridge.startListening({ startMs: start, endMs: end }, () => {
          if (!stopped) onChange();
        });
        if (stopped) fn();
        else unsub = fn;
      })();
      return () => {
        stopped = true;
        unsub?.();
      };
    },
  };
}

export async function getDeviceCalendarAccess(
  bridge: DeviceCalendarNativeBridge = deviceCalendarNativeBridge,
): Promise<DeviceAccessStatus> {
  return bridge.checkAccess();
}

export async function requestDeviceCalendarAccess(
  bridge: DeviceCalendarNativeBridge = deviceCalendarNativeBridge,
): Promise<DeviceAccessStatus> {
  return bridge.requestFullAccess();
}

export async function listAllDeviceCalendars(
  bridge: DeviceCalendarNativeBridge = deviceCalendarNativeBridge,
): Promise<CalendarSourceInfo[]> {
  if (!bridge.isAvailable()) return [];
  const access = await bridge.checkAccess();
  if (access !== 'granted') return [];
  const settings = await loadDeviceCalendarSettings();
  const native = await bridge.listCalendars();
  return native.map((cal, index) => {
    const mapped = mapNativeCalendar(cal, index, settings.colorOverrides[cal.id]);
    return {
      id: mapped.id,
      name: mapped.name,
      color: mapped.color,
      sourceKind: 'device' as const,
      readOnly: mapped.readOnly,
      accountLabel: mapped.accountLabel,
    };
  });
}
