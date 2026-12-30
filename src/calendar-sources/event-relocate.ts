/**
 * Cross-calendar move helpers for EventModal / App save path.
 *
 * Moving must never delete first: a failed create after delete loses the event.
 * Read-only and ICS targets are rejected. Device-calendar events cannot be
 * relocated via delete+create: that drops guests, reminders, and other fields
 * Beacon does not edit. Signed-in Google / Microsoft / iCloud events have the
 * same constraint. Same-calendar edits update the event in place instead.
 */

import type { CalendarEvent, CalendarInfo } from '../types';
import { isDeviceCalendarEvent } from './types';
import { isDirectCalendarEvent } from './direct/ids';

function staysOnProviderCalendar(event: CalendarEvent): boolean {
  return isDeviceCalendarEvent(event) || isDirectCalendarEvent(event);
}

export function calendarsSelectableInEventModal(
  calendars: CalendarInfo[],
  editing: CalendarEvent | null,
): CalendarInfo[] {
  if (!editing) {
    return calendars.filter((cal) => !cal.readOnly);
  }
  // Device and signed-in events stay on their provider calendar. Recreating
  // on another calendar would drop guests and reminders, so the picker only
  // offers the current one.
  if (staysOnProviderCalendar(editing)) {
    return calendars.filter((cal) => cal.id === editing.calendarId);
  }
  // Keep the event's current calendar visible even when read-only so the
  // select stays valid; every other option must be writable.
  return calendars.filter((cal) => !cal.readOnly || cal.id === editing.calendarId);
}

export function assertWritableCalendarTarget(
  calendars: CalendarInfo[],
  calendarId: string,
): CalendarInfo {
  const target = calendars.find((cal) => cal.id === calendarId);
  if (!target) {
    throw new Error('That calendar is not available.');
  }
  if (target.readOnly) {
    throw new Error('This calendar is read-only. Events here cannot be changed in Beacon.');
  }
  return target;
}

export function assertCanRelocateEvent(event: CalendarEvent, targetCalendarId: string): void {
  if (event.calendarId === targetCalendarId) return;
  if (event.readOnly) {
    throw new Error('This calendar is read-only. Events here cannot be changed in Beacon.');
  }
  if (isDeviceCalendarEvent(event)) {
    throw new Error(
      "Device-calendar events can't be moved to another calendar in Beacon. "
        + 'Moving would drop guests and reminders. Change the calendar in your device calendar app, '
        + 'or edit this event without changing calendars.',
    );
  }
  if (isDirectCalendarEvent(event)) {
    throw new Error(
      "Signed-in calendar events can't be moved to another calendar in Beacon. "
        + 'Moving would drop guests and reminders. Change the calendar in the provider app, '
        + 'or edit this event without changing calendars.',
    );
  }
}

/**
 * Create on the destination first, then remove the source copy.
 * If create throws, the original is untouched. If delete throws after a
 * successful create, the caller may briefly see a duplicate — better than loss.
 */
export async function relocateEventAcrossCalendars(opts: {
  fromCalendarId: string;
  toCalendarId: string;
  eventId: string;
  create: () => Promise<unknown>;
  remove: () => Promise<unknown>;
}): Promise<void> {
  if (opts.fromCalendarId === opts.toCalendarId) {
    throw new Error('Source and destination calendars must differ.');
  }
  await opts.create();
  await opts.remove();
}
