import { useState, useCallback, useRef } from 'react';
import { CalendarEvent, CalendarInfo, CalendarColorMember, resolveCalendarColor } from '../types';
import {
  haFetch, hasToken, callBeaconAction, BeaconActionError, HaNotConfiguredError, HaUnreachableError,
} from '../api/ha-rest';
import { HomeAssistantClient, toWsEventPayload } from '../api/homeassistant';
import { LoadedEventRange, mergeEventsForRange, recordLoadedRange } from '../utils/event-fetch-range';

/**
 * Re-thrown by createEvent/updateEvent/deleteEvent when HA reports the calendar
 * doesn't support that operation (CalendarEntityFeature.CREATE_EVENT /
 * UPDATE_EVENT / DELETE_EVENT unset — common for many read-only or limited
 * providers). Callers can catch this specifically to offer a fallback (e.g.
 * delete + recreate for updates) instead of showing a raw error.
 */
export class CalendarNotSupportedError extends Error {
  constructor(op: 'create' | 'update' | 'delete') {
    super(`This calendar does not support event ${op === 'create' ? 'creation' : op === 'update' ? 'editing' : 'deletion'}.`);
    this.name = 'CalendarNotSupportedError';
  }
}

function isNotSupported(err: unknown): boolean {
  if (err instanceof BeaconActionError) return err.code === 'not_supported';
  if (err && typeof err === 'object' && 'code' in err) return (err as { code?: string }).code === 'not_supported';
  return false;
}

/**
 * No Home Assistant is a normal setup, and losing the connection (or leaving
 * the page mid-request) is expected on a wall display, so neither is reported
 * as an error. HTTP errors and malformed responses still are.
 */
function logCalendarFailure(message: string, err: unknown): void {
  if (err instanceof HaNotConfiguredError) return;
  if (err instanceof HaUnreachableError) {
    console.warn(message, err);
    return;
  }
  console.error(message, err);
}

/**
 * Calendar events hook — uses HA REST API via haFetch.
 * Works with both direct HA connections and the add-on API proxy.
 * The `connected` flag indicates whether the HA API is reachable.
 *
 * `colorOptions` lets callers pass user-customized calendar colors and
 * family members so calendar/event colors resolve identically here as on
 * the Dashboard (user override > family-member-linked color > positional
 * palette fallback) — see resolveCalendarColor in ../types.
 */
export function useCalendarEvents(
  connected: boolean,
  colorOptions?: {
    calendarColors?: Record<string, string>;
    members?: CalendarColorMember[];
  },
  getClient?: () => HomeAssistantClient | null,
) {
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loadedRanges, setLoadedRanges] = useState<LoadedEventRange[]>([]);
  const [loading, setLoading] = useState(false);
  // Wall displays don't show a console. After repeated transport failures
  // (wrong HA URL, CORS, network down), surface that on the calendar itself.
  // The header "Connecting..." badge only covers connected===false; proxy
  // mode can stay connected=true after a one-shot status check while later
  // calendar REST calls keep throwing HaUnreachableError.
  const [unreachable, setUnreachable] = useState(false);
  const calendarsRef = useRef<CalendarInfo[]>([]);
  const colorOptionsRef = useRef(colorOptions);
  colorOptionsRef.current = colorOptions;
  const consecutiveUnreachableRef = useRef(0);
  // Distinguishes "HA returned no calendars" from "the calendars request
  // never came back", so an outage does not look like an empty account.
  const calendarsUnreachableRef = useRef(false);
  // Bumped per requested window so a slower response for the same window
  // cannot overwrite a newer one. Distinct windows still merge.
  const rangeEpoch = useRef(new Map<string, number>());

  const markReachableSuccess = useCallback(() => {
    consecutiveUnreachableRef.current = 0;
    setUnreachable(false);
  }, []);

  const markUnreachableFailure = useCallback(() => {
    consecutiveUnreachableRef.current += 1;
    if (consecutiveUnreachableRef.current >= 2) {
      setUnreachable(true);
    }
  }, []);

  const fetchCalendars = useCallback(async () => {
    if (!connected && !hasToken()) return [];

    try {
      const data = await haFetch('/api/calendars') as Array<{ entity_id: string; name: string }>;
      const cals = data.map((cal, index) => ({
        id: cal.entity_id,
        name: cal.name,
        color: resolveCalendarColor(cal.entity_id, index, colorOptionsRef.current),
      }));
      calendarsRef.current = cals;
      calendarsUnreachableRef.current = false;
      markReachableSuccess();
      setCalendars(cals);
      return cals;
    } catch (err) {
      logCalendarFailure('Failed to fetch calendars:', err);
      if (err instanceof HaUnreachableError) {
        calendarsUnreachableRef.current = true;
        markUnreachableFailure();
      } else {
        calendarsUnreachableRef.current = false;
      }
      // HaNotConfiguredError stays silent — do not set unreachable.
      return [];
    }
  }, [connected, markReachableSuccess, markUnreachableFailure]);

  const fetchEvents = useCallback(async (start: string, end: string) => {
    if (!connected && !hasToken()) return;

    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return;

    const rangeKey = `${startMs}:${endMs}`;
    const epoch = (rangeEpoch.current.get(rangeKey) ?? 0) + 1;
    rangeEpoch.current.set(rangeKey, epoch);
    const stillCurrent = () => rangeEpoch.current.get(rangeKey) === epoch;
    const range = { startMs, endMs };

    const markRangeLoaded = () => {
      if (!stillCurrent()) return;
      setLoadedRanges((prev) => recordLoadedRange(prev, range, Date.now()));
    };

    const commit = (incoming: CalendarEvent[], keepCalendarIds?: ReadonlySet<string>) => {
      if (!stillCurrent()) return;
      setEvents((prev) => {
        const retained = keepCalendarIds && keepCalendarIds.size > 0
          ? prev.filter((event) => keepCalendarIds.has(event.calendarId))
          : [];
        return mergeEventsForRange(prev, [...incoming, ...retained], range);
      });
      markRangeLoaded();
    };

    setLoading(true);
    try {
      let cals = calendarsRef.current;
      if (cals.length === 0) {
        cals = (await fetchCalendars()) || [];
      }
      if (!stillCurrent()) return;
      // No calendars: remember the window so the dashboard can leave the
      // loading state. A real empty list drops HA events previously cached
      // in it. An unreachable calendars request must keep the last events
      // so the on-screen note is not a lie over a blank window.
      if (cals.length === 0) {
        if (calendarsUnreachableRef.current) {
          markRangeLoaded();
        } else {
          commit([]);
        }
        return;
      }

      const allEvents: CalendarEvent[] = [];
      let fetchedOk = 0;
      let sawUnreachable = false;
      const unreachableCalendarIds = new Set<string>();
      for (const cal of cals) {
        try {
          const params = new URLSearchParams({ start, end });
          const result = await haFetch(`/api/calendars/${cal.id}?${params}`) as Array<{
            uid?: string;
            summary: string;
            start: string | { dateTime: string; date: string };
            end: string | { dateTime: string; date: string };
            description?: string;
            location?: string;
            recurrence_id?: string;
          }>;

          fetchedOk += 1;
          for (const ev of (result || [])) {
            const startStr = typeof ev.start === 'string' ? ev.start : (ev.start.dateTime || ev.start.date);
            const endStr = typeof ev.end === 'string' ? ev.end : (ev.end.dateTime || ev.end.date);
            const allDay = typeof ev.start === 'string'
              ? ev.start.length === 10
              : !!ev.start.date && !ev.start.dateTime;

            // Prefer a real provider uid. Some calendar integrations don't
            // return one — in that case fall back to a synthetic composite
            // id for React keys/UI purposes, but flag it as unstable so
            // edit/delete against HA's calendar services (which require a
            // real uid) can be blocked with a clear error instead of
            // silently no-op'ing server-side.
            const realUid = ev.uid || ev.recurrence_id;
            allEvents.push({
              id: realUid || `${cal.id}-${allEvents.length}`,
              title: ev.summary,
              start: startStr,
              end: endStr,
              allDay,
              description: ev.description,
              location: ev.location,
              calendarId: cal.id,
              calendarName: cal.name,
              color: cal.color,
              hasStableId: !!realUid,
            });
          }
        } catch (err) {
          logCalendarFailure(`Failed to fetch events for ${cal.name}:`, err);
          if (err instanceof HaUnreachableError) {
            sawUnreachable = true;
            unreachableCalendarIds.add(cal.id);
          }
        }
      }

      if (!stillCurrent()) return;
      if (fetchedOk > 0) {
        // A partial outage is not a full recovery: keep counting toward the
        // on-screen note, and do not drop the calendars we could not reach.
        if (sawUnreachable) markUnreachableFailure();
        else markReachableSuccess();
        allEvents.sort((a, b) => a.start.localeCompare(b.start));
        // Merge into events already loaded for other windows. Replacing the
        // whole list would blank today while a later dashboard day loads.
        commit(allEvents, unreachableCalendarIds);
      } else if (sawUnreachable) {
        markUnreachableFailure();
        // Every calendar request failed with no response. Keep the last
        // events for this window; still record the range so loading ends.
        markRangeLoaded();
      } else {
        allEvents.sort((a, b) => a.start.localeCompare(b.start));
        commit(allEvents);
      }
    } finally {
      if (stillCurrent()) setLoading(false);
    }
  }, [connected, fetchCalendars, markReachableSuccess, markUnreachableFailure]);

  /**
   * Create a new calendar event. HA requires the calendar/event/create WS
   * command (not calendar.create_event REST service) to support recurring
   * events (rrule) — the service silently ignores/rejects rrule. When a live
   * HomeAssistantClient is available (standalone mode, direct browser WS
   * connection), this calls its createEvent method directly. Otherwise
   * (add-on/proxy mode, no browser-side token) it routes through the add-on
   * server's /beacon-action/calendar-event bridge, which opens the WS
   * connection server-side using SUPERVISOR_TOKEN.
   *
   * Many calendar providers don't support event creation at all
   * (CalendarEntityFeature.CREATE_EVENT unset) — HA reports that as error
   * code "not_supported", which is normalized here into
   * CalendarNotSupportedError so callers can detect it and show a clear
   * message instead of a raw error.
   */
  const createEvent = useCallback(async (
    calendarId: string,
    event: {
      summary: string;
      start_date_time?: string;
      end_date_time?: string;
      start_date?: string;
      end_date?: string;
      description?: string;
      location?: string;
      rrule?: string;
    }
  ) => {
    try {
      const client = getClient?.();
      if (client?.isConnected) {
        await client.createEvent(calendarId, event);
      } else {
        await callBeaconAction('/beacon-action/calendar-event', {
          op: 'create',
          entity_id: calendarId,
          event: toWsEventPayload(event),
        });
      }
    } catch (err) {
      if (isNotSupported(err)) throw new CalendarNotSupportedError('create');
      throw err;
    }
  }, [getClient]);

  /**
   * Update an existing event. HA moved this off the `calendar.update_event`
   * REST service to a WS-only command in current core (see
   * homeassistant/components/calendar/__init__.py) — POSTing to
   * /api/services/calendar/update_event now 400s because the service no
   * longer exists. When a live HomeAssistantClient is available
   * (standalone mode, direct browser WS connection), this calls its
   * updateEvent method directly. Otherwise (add-on/proxy mode, no
   * browser-side token) it routes through the add-on server's
   * /beacon-action/calendar-event bridge, which opens the WS connection
   * server-side using SUPERVISOR_TOKEN.
   *
   * Many calendar providers don't support event updates at all
   * (CalendarEntityFeature.UPDATE_EVENT unset) — HA reports that as error
   * code "not_supported", which is normalized here into
   * CalendarNotSupportedError so callers can detect it and offer a
   * delete+recreate fallback instead of showing a raw error.
   */
  const updateEvent = useCallback(async (
    calendarId: string,
    uid: string,
    event: {
      summary?: string;
      start_date_time?: string;
      end_date_time?: string;
      start_date?: string;
      end_date?: string;
      description?: string;
    }
  ) => {
    try {
      const client = getClient?.();
      if (client?.isConnected) {
        await client.updateEvent(calendarId, uid, event);
      } else {
        await callBeaconAction('/beacon-action/calendar-event', {
          op: 'update',
          entity_id: calendarId,
          uid,
          event: toWsEventPayload(event),
        });
      }
    } catch (err) {
      if (isNotSupported(err)) throw new CalendarNotSupportedError('update');
      throw err;
    }
  }, [getClient]);

  /**
   * Delete an event. Same WS-only migration and not-supported handling as
   * updateEvent above — see that doc comment for the full explanation.
   */
  const deleteEvent = useCallback(async (calendarId: string, uid: string) => {
    try {
      const client = getClient?.();
      if (client?.isConnected) {
        await client.deleteEvent(calendarId, uid);
      } else {
        await callBeaconAction('/beacon-action/calendar-event', {
          op: 'delete',
          entity_id: calendarId,
          uid,
        });
      }
    } catch (err) {
      if (isNotSupported(err)) throw new CalendarNotSupportedError('delete');
      throw err;
    }
  }, [getClient]);

  return {
    calendars,
    events,
    loadedRanges,
    loading,
    unreachable,
    fetchCalendars,
    fetchEvents,
    createEvent,
    updateEvent,
    deleteEvent,
  };
}
