/**
 * Calendar source abstraction for Beacon.
 *
 * Phase 1: local (Beacon), ICS feeds, and on-device OS calendars.
 * Later phases plug in Google / Microsoft OAuth and iCloud CalDAV without
 * changing the merge + CRUD routing in App.
 */

import type {
  CalendarEvent,
  CalendarInfo,
  CalendarSourceKind,
  RecurrenceFrequency,
} from '../types';

export type { CalendarSourceKind };

/** How much of a recurring series a mutation should affect. */
export type RecurrenceEditScope = 'this' | 'thisAndFuture' | 'all';

export interface CalendarSourceInfo extends CalendarInfo {
  sourceKind: CalendarSourceKind;
  /** False when the OS / provider marks the calendar read-only. */
  readOnly: boolean;
  /** Account / feed label shown under the calendar name (optional). */
  accountLabel?: string;
}

export interface EventMutationInput {
  summary?: string;
  description?: string;
  location?: string;
  start_date_time?: string;
  end_date_time?: string;
  start_date?: string;
  end_date?: string;
  rrule?: string;
  recurrence?: RecurrenceFrequency;
  recurrenceEnd?: string;
}

export interface EventMutationOptions {
  /** Required for recurring device/OS events. Defaults are never applied silently for series edits. */
  scope?: RecurrenceEditScope;
  /** Occurrence start (epoch ms) for `this` / `thisAndFuture` scopes. */
  instanceStartMs?: number;
  /**
   * Native series master id for scope `all`. When set, mutations target the
   * master (Android) / shared eventIdentifier (iOS) without a mid-series
   * instanceDate.
   */
  seriesMasterId?: string;
  /** Series first-occurrence start — required to apply time deltas for scope `all`. */
  seriesStartMs?: number;
}

/**
 * One pluggable calendar backend. Implementations must not write event
 * payloads into Beacon backups — only user preferences (enabled calendars).
 */
export interface CalendarSource {
  readonly id: string;
  readonly kind: CalendarSourceKind;
  listCalendars(): Promise<CalendarSourceInfo[]>;
  listEvents(range: { start: Date; end: Date }): Promise<CalendarEvent[]>;
  createEvent?(calendarId: string, data: EventMutationInput): Promise<CalendarEvent | null | void>;
  updateEvent?(
    calendarId: string,
    eventId: string,
    data: EventMutationInput,
    options?: EventMutationOptions,
  ): Promise<void>;
  deleteEvent?(
    calendarId: string,
    eventId: string,
    options?: EventMutationOptions,
  ): Promise<void>;
  /**
   * Subscribe to external changes. Returns an unsubscribe function.
   * No-op sources may return a no-op unsubscribe.
   */
  subscribe?(onChange: () => void): () => void;
}

/** Prefix for Beacon calendar ids that route to the device OS source. */
export const DEVICE_CALENDAR_ID_PREFIX = 'device:';

export function isDeviceCalendarId(calendarId: string): boolean {
  return calendarId.startsWith(DEVICE_CALENDAR_ID_PREFIX);
}

export function toDeviceCalendarId(nativeId: string): string {
  return `${DEVICE_CALENDAR_ID_PREFIX}${nativeId}`;
}

export function nativeIdFromDeviceCalendarId(calendarId: string): string | null {
  if (!isDeviceCalendarId(calendarId)) return null;
  return calendarId.slice(DEVICE_CALENDAR_ID_PREFIX.length) || null;
}

/** True when an event came from a device calendar source. */
export function isDeviceCalendarEvent(event: Pick<CalendarEvent, 'calendarId' | 'sourceKind'>): boolean {
  return event.sourceKind === 'device' || isDeviceCalendarId(event.calendarId);
}
