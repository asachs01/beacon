/**
 * Thin wrapper around `@ebarooni/capacitor-calendar`.
 *
 * All native calls go through here so tests can stub the bridge and web /
 * HA add-on builds never touch the OS calendar APIs.
 */

import { Capacitor, type PermissionState, type PluginListenerHandle } from '@capacitor/core';
import type { Calendar as NativeCalendar } from '@ebarooni/capacitor-calendar';
import type { CalendarEvent as NativeCalendarEvent } from '@ebarooni/capacitor-calendar';
import type { EventRecurrenceRule } from '@ebarooni/capacitor-calendar';

export type DevicePermissionState = PermissionState;

export type DeviceAccessStatus =
  | 'unavailable'
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'writeOnly';

export interface DeviceNativeCalendar {
  id: string;
  title: string;
  color: string | null;
  readOnly: boolean;
  accountLabel?: string;
}

export interface DeviceNativeEvent {
  id: string;
  calendarId: string;
  title: string;
  description: string | null;
  location: string | null;
  startMs: number;
  endMs: number;
  /** First occurrence / master DTSTART from the plugin (`seriesStartDate`). */
  seriesStartMs: number | null;
  allDay: boolean;
  timezone: string | null;
  isPartOfSeries: boolean;
  masterId: string | null;
}

export interface DeviceCreateEventInput {
  calendarId: string;
  title: string;
  description?: string;
  location?: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  recurrence?: EventRecurrenceRule;
}

export interface DeviceModifyEventInput {
  id: string;
  title?: string;
  description?: string;
  location?: string;
  startMs?: number;
  endMs?: number;
  allDay?: boolean;
  calendarId?: string;
  instanceStartMs?: number;
  /** 0 = this event, 1 = this and future (matches EventSpan). */
  span: 0 | 1;
  recurrence?: EventRecurrenceRule;
}

export interface DeviceDeleteEventInput {
  id: string;
  instanceStartMs?: number;
  span: 0 | 1;
}

export interface DeviceCalendarNativeBridge {
  isAvailable(): boolean;
  checkAccess(): Promise<DeviceAccessStatus>;
  requestFullAccess(): Promise<DeviceAccessStatus>;
  listCalendars(): Promise<DeviceNativeCalendar[]>;
  listEvents(range: { startMs: number; endMs: number; calendarIds?: string[] }): Promise<DeviceNativeEvent[]>;
  createEvent(input: DeviceCreateEventInput): Promise<string | null>;
  modifyEvent(input: DeviceModifyEventInput): Promise<void>;
  deleteEvent(input: DeviceDeleteEventInput): Promise<void>;
  startListening(range: { startMs: number; endMs: number }, onChange: () => void): Promise<() => void>;
}

function mapPermission(state: PermissionState | undefined): DeviceAccessStatus {
  if (state === 'granted') return 'granted';
  if (state === 'denied') return 'denied';
  return 'prompt';
}

function mapCalendar(cal: NativeCalendar): DeviceNativeCalendar {
  const title = (cal.title || cal.internalTitle || 'Calendar').trim() || 'Calendar';
  const readOnly = cal.allowsContentModifications === false || cal.isImmutable === true;
  const accountLabel =
    cal.accountName ||
    cal.ownerAccount ||
    cal.source?.title ||
    undefined;
  return {
    id: cal.id,
    title,
    color: cal.color,
    readOnly,
    accountLabel: accountLabel || undefined,
  };
}

function mapEvent(ev: NativeCalendarEvent): DeviceNativeEvent {
  const seriesStart = typeof ev.seriesStartDate === 'number' && Number.isFinite(ev.seriesStartDate)
    ? ev.seriesStartDate
    : null;
  return {
    id: ev.id,
    calendarId: ev.calendarId || '',
    title: ev.title || '',
    description: ev.description,
    location: ev.location,
    startMs: ev.startDate,
    endMs: ev.endDate,
    seriesStartMs: seriesStart,
    allDay: !!ev.isAllDay,
    timezone: ev.timezone,
    isPartOfSeries: !!ev.isPartOfSeries,
    masterId: ev.masterId,
  };
}

async function loadPlugin() {
  const mod = await import('@ebarooni/capacitor-calendar');
  return mod;
}

export const deviceCalendarNativeBridge: DeviceCalendarNativeBridge = {
  isAvailable() {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  },

  async checkAccess() {
    if (!this.isAvailable()) return 'unavailable';
    try {
      const { CapacitorCalendar } = await loadPlugin();
      const { result } = await CapacitorCalendar.checkAllPermissions();
      const read = mapPermission(result.readCalendar);
      const write = mapPermission(result.writeCalendar);
      if (read === 'granted') return 'granted';
      // iOS "Add Events Only" grants write without read — we cannot list events.
      if (write === 'granted') return 'writeOnly';
      if (read === 'denied' || write === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'unavailable';
    }
  },

  async requestFullAccess() {
    if (!this.isAvailable()) return 'unavailable';
    try {
      const { CapacitorCalendar } = await loadPlugin();
      await CapacitorCalendar.requestFullCalendarAccess();
      return this.checkAccess();
    } catch {
      return this.checkAccess();
    }
  },

  async listCalendars() {
    const { CapacitorCalendar } = await loadPlugin();
    const { result } = await CapacitorCalendar.listCalendars();
    return (result || []).map(mapCalendar);
  },

  async listEvents(range) {
    const { CapacitorCalendar } = await loadPlugin();
    const { result } = await CapacitorCalendar.listEventsInRange({
      from: range.startMs,
      to: range.endMs,
      calendarIds: range.calendarIds,
    });
    return (result || []).map(mapEvent);
  },

  async createEvent(input) {
    const { CapacitorCalendar } = await loadPlugin();
    const { id } = await CapacitorCalendar.createEvent({
      title: input.title,
      description: input.description,
      location: input.location,
      startDate: input.startMs,
      endDate: input.endMs,
      isAllDay: input.allDay,
      calendarId: input.calendarId,
      recurrence: input.recurrence,
    });
    return id ?? null;
  },

  async modifyEvent(input) {
    const { CapacitorCalendar, EventSpan } = await loadPlugin();
    await CapacitorCalendar.modifyEvent({
      id: input.id,
      title: input.title,
      description: input.description,
      location: input.location,
      startDate: input.startMs,
      endDate: input.endMs,
      isAllDay: input.allDay,
      calendarId: input.calendarId,
      instanceDate: input.instanceStartMs,
      span: input.span === 1 ? EventSpan.THIS_AND_FUTURE_EVENTS : EventSpan.THIS_EVENT,
      recurrence: input.recurrence,
    });
  },

  async deleteEvent(input) {
    const { CapacitorCalendar, EventSpan } = await loadPlugin();
    await CapacitorCalendar.deleteEvent({
      id: input.id,
      instanceDate: input.instanceStartMs,
      span: input.span === 1 ? EventSpan.THIS_AND_FUTURE_EVENTS : EventSpan.THIS_EVENT,
    });
  },

  async startListening(range, onChange) {
    if (!this.isAvailable()) return () => {};
    const { CapacitorCalendar } = await loadPlugin();
    let handle: PluginListenerHandle | undefined;
    try {
      handle = await CapacitorCalendar.addListener('calendarChanged', () => {
        onChange();
      });
      await CapacitorCalendar.startListening({
        from: range.startMs,
        to: range.endMs,
      });
    } catch {
      // Listening is best-effort; resume/visibility refresh still runs.
    }
    return () => {
      void (async () => {
        try {
          await handle?.remove();
        } catch {
          /* ignore */
        }
        try {
          await CapacitorCalendar.stopListening();
        } catch {
          /* ignore */
        }
      })();
    };
  },
};
