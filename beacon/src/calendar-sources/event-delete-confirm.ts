/**
 * Delete confirmation rules for calendars that live outside Beacon's own store.
 *
 * One-time device and signed-in events need an explicit confirm before Beacon
 * removes them from the provider. Recurring events use the recurrence-scope
 * dialog instead (that dialog is itself the confirmation).
 */

import type { CalendarEvent } from '../types';
import { isDeviceCalendarEvent } from './types';
import { isDirectCalendarEvent } from './direct/ids';

export function needsDeviceEventDeleteConfirm(event: CalendarEvent | null | undefined): boolean {
  if (!event) return false;
  if (!isDeviceCalendarEvent(event) && !isDirectCalendarEvent(event)) return false;
  if (event.isPartOfSeries) return false;
  return true;
}
