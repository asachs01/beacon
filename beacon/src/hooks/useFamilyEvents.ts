import { useMemo } from 'react';
import { parseISO, isSameDay, startOfDay } from 'date-fns';
import { CalendarEvent } from '../types';
import { FamilyMember } from '../types/family';

export interface FamilyEventsMap {
  /** Events keyed by member ID */
  byMember: Map<string, CalendarEvent[]>;
  /** Events with no matching family member */
  other: CalendarEvent[];
}

/**
 * Groups a given day's calendar events by family member using their
 * primary calendar and any additional calendars. A calendar linked to
 * several members contributes its events to each of those members, once
 * per column. Unmatched events go into `other`.
 */
export function groupFamilyEvents(
  events: CalendarEvent[],
  members: FamilyMember[],
  referenceDate: Date = new Date(),
): FamilyEventsMap {
  const day = startOfDay(referenceDate);
  const todayEvents = events.filter((e) =>
    isSameDay(startOfDay(parseISO(e.start)), day),
  );

  // calendarId → every member who lists that calendar (primary or additional)
  const calToMembers = new Map<string, string[]>();
  const linkCalendar = (calendarId: string | undefined, memberId: string) => {
    if (!calendarId) return;
    const linked = calToMembers.get(calendarId);
    if (!linked) {
      calToMembers.set(calendarId, [memberId]);
      return;
    }
    if (!linked.includes(memberId)) linked.push(memberId);
  };
  for (const m of members) {
    linkCalendar(m.calendar_entity, m.id);
    for (const entity of m.additional_calendar_entities || []) {
      linkCalendar(entity, m.id);
    }
  }

  const byMember = new Map<string, CalendarEvent[]>();
  const seenInColumn = new Map<string, Set<string>>();
  for (const m of members) {
    byMember.set(m.id, []);
    seenInColumn.set(m.id, new Set());
  }

  const other: CalendarEvent[] = [];

  for (const event of todayEvents) {
    const memberIds = calToMembers.get(event.calendarId);
    if (!memberIds || memberIds.length === 0) {
      other.push(event);
      continue;
    }

    let matched = false;
    const key = `${event.calendarId}\0${event.id}\0${event.start}`;
    for (const memberId of memberIds) {
      const column = byMember.get(memberId);
      const seen = seenInColumn.get(memberId);
      if (!column || !seen) continue;
      matched = true;
      if (seen.has(key)) continue;
      seen.add(key);
      column.push(event);
    }
    if (!matched) other.push(event);
  }

  // Sort each member's events by start time
  for (const evts of byMember.values()) {
    evts.sort((a, b) => a.start.localeCompare(b.start));
  }
  other.sort((a, b) => a.start.localeCompare(b.start));

  return { byMember, other };
}

export function useFamilyEvents(
  events: CalendarEvent[],
  members: FamilyMember[],
  referenceDate: Date = new Date(),
): FamilyEventsMap {
  return useMemo(
    () => groupFamilyEvents(events, members, referenceDate),
    [events, members, referenceDate],
  );
}
