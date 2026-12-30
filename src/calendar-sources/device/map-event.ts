/**
 * Map OS calendar rows into Beacon `CalendarEvent`s and back for mutations.
 */

import { format, parseISO } from 'date-fns';
import type { CalendarEvent, RecurrenceFrequency } from '../../types';
import { getCalendarColor } from '../../types';
import type { EventMutationInput } from '../types';
import { toDeviceCalendarId } from '../types';
import type { DeviceNativeCalendar, DeviceNativeEvent } from './native-bridge';

const DEVICE_EVENT_ID_PREFIX = 'device-ev:';

export function toBeaconDeviceEventId(nativeEventId: string, instanceStartMs: number): string {
  return `${DEVICE_EVENT_ID_PREFIX}${nativeEventId}:${instanceStartMs}`;
}

export function parseBeaconDeviceEventId(id: string): { nativeEventId: string; instanceStartMs: number } | null {
  if (!id.startsWith(DEVICE_EVENT_ID_PREFIX)) return null;
  const rest = id.slice(DEVICE_EVENT_ID_PREFIX.length);
  const idx = rest.lastIndexOf(':');
  if (idx <= 0) return null;
  const nativeEventId = rest.slice(0, idx);
  const instanceStartMs = Number(rest.slice(idx + 1));
  if (!nativeEventId || !Number.isFinite(instanceStartMs)) return null;
  return { nativeEventId, instanceStartMs };
}

function padColor(hex: string | null | undefined, index: number): string {
  if (hex && /^#[0-9a-fA-F]{6}/.test(hex)) return hex.slice(0, 7);
  if (hex && /^#[0-9a-fA-F]{8}$/.test(hex)) return `#${hex.slice(1, 7)}`;
  return getCalendarColor(index);
}

export function mapNativeCalendar(
  cal: DeviceNativeCalendar,
  index: number,
  colorOverride?: string,
): {
  id: string;
  name: string;
  color: string;
  readOnly: boolean;
  accountLabel?: string;
  nativeId: string;
} {
  return {
    id: toDeviceCalendarId(cal.id),
    nativeId: cal.id,
    name: cal.title,
    color: colorOverride || padColor(cal.color, index),
    readOnly: cal.readOnly,
    accountLabel: cal.accountLabel,
  };
}

function formatAllDayStart(ms: number): string {
  return format(new Date(ms), 'yyyy-MM-dd');
}

function formatAllDayEnd(ms: number): string {
  // EventKit / CalendarContract all-day end is exclusive (day after last day).
  // Beacon UI treats end as exclusive for all-day when matching HA semantics.
  return format(new Date(ms), 'yyyy-MM-dd');
}

function formatDateTimeLocal(ms: number): string {
  return format(new Date(ms), "yyyy-MM-dd'T'HH:mm:ss");
}

export function mapNativeEventToBeacon(
  ev: DeviceNativeEvent,
  calendar: { id: string; name: string; color: string; readOnly: boolean },
): CalendarEvent {
  const start = ev.allDay ? formatAllDayStart(ev.startMs) : formatDateTimeLocal(ev.startMs);
  const end = ev.allDay ? formatAllDayEnd(ev.endMs) : formatDateTimeLocal(ev.endMs);
  return {
    id: toBeaconDeviceEventId(ev.id, ev.startMs),
    title: ev.title || '(No title)',
    start,
    end,
    allDay: ev.allDay,
    description: ev.description || undefined,
    location: ev.location || undefined,
    calendarId: calendar.id,
    calendarName: calendar.name,
    color: calendar.color,
    hasStableId: true,
    sourceKind: 'device',
    readOnly: calendar.readOnly,
    externalEventId: ev.id,
    seriesMasterId: ev.isPartOfSeries ? (ev.masterId || ev.id) : undefined,
    seriesStartMs: ev.isPartOfSeries
      ? (ev.seriesStartMs ?? ev.startMs)
      : undefined,
    instanceStartMs: ev.startMs,
    isPartOfSeries: ev.isPartOfSeries,
  };
}

/** Deduplicate by native event id + occurrence start (same event listed twice). */
export function dedupeDeviceEvents(events: CalendarEvent[]): CalendarEvent[] {
  const seen = new Set<string>();
  const out: CalendarEvent[] = [];
  for (const ev of events) {
    const key = `${ev.externalEventId ?? ev.id}|${ev.instanceStartMs ?? ev.start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ev);
  }
  return out;
}

export function mutationToNativeTimes(data: EventMutationInput): {
  startMs: number;
  endMs: number;
  allDay: boolean;
} {
  const allDay = !!data.start_date;
  if (allDay) {
    const start = parseISO(`${data.start_date}T00:00:00`);
    // Exclusive end date: when UI sends same day, bump to next day for the OS.
    let endDate = data.end_date || data.start_date!;
    if (endDate <= data.start_date!) {
      const next = new Date(start);
      next.setDate(next.getDate() + 1);
      endDate = format(next, 'yyyy-MM-dd');
    }
    const end = parseISO(`${endDate}T00:00:00`);
    return { startMs: start.getTime(), endMs: end.getTime(), allDay: true };
  }
  const startMs = parseISO(data.start_date_time || '').getTime();
  const endMs = parseISO(data.end_date_time || '').getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new Error('Invalid event times');
  }
  return { startMs, endMs, allDay: false };
}

export function recurrenceFromMutation(
  data: EventMutationInput,
): { frequency: Exclude<RecurrenceFrequency, 'none'>; interval: number; end?: number } | undefined {
  const freq = data.recurrence;
  if (!freq || freq === 'none') return undefined;
  const end = data.recurrenceEnd
    ? parseISO(`${data.recurrenceEnd}T23:59:59`).getTime()
    : undefined;
  return {
    frequency: freq,
    interval: 1,
    end: Number.isFinite(end) ? end : undefined,
  };
}
