import { describe, expect, it } from 'vitest';
import { CalendarEvent } from '../types';
import { FamilyMember } from '../types/family';
import { groupFamilyEvents } from './useFamilyEvents';

const DAY = '2026-12-07';

function member(
  id: string,
  calendar: string | undefined,
  additional: string[] = [],
): FamilyMember {
  return {
    id,
    name: id,
    avatar: '👤',
    color: '#3b82f6',
    role: 'child',
    calendar_entity: calendar,
    additional_calendar_entities: additional,
  };
}

function event(partial: Partial<CalendarEvent> & Pick<CalendarEvent, 'id' | 'calendarId'>): CalendarEvent {
  return {
    title: partial.title ?? partial.id,
    start: partial.start ?? `${DAY}T15:00:00`,
    end: partial.end ?? `${DAY}T16:00:00`,
    allDay: partial.allDay ?? false,
    calendarName: partial.calendarName ?? partial.calendarId,
    color: partial.color ?? '#10b981',
    ...partial,
  };
}

function titles(events: CalendarEvent[] | undefined): string[] {
  return (events ?? []).map((item) => item.id);
}

describe('groupFamilyEvents', () => {
  it('shows a calendar assigned to two people in both columns', () => {
    const members = [
      member('ada', 'calendar.ada'),
      member('ben', 'calendar.ben', ['calendar.family']),
      member('cleo', 'calendar.family'),
    ];
    const shared = event({ id: 'picnic', calendarId: 'calendar.family', title: 'Picnic' });
    const adaOnly = event({ id: 'piano', calendarId: 'calendar.ada', title: 'Piano', start: `${DAY}T09:00:00` });

    const { byMember, other } = groupFamilyEvents([shared, adaOnly], members, new Date(`${DAY}T12:00:00`));

    expect(titles(byMember.get('ben'))).toEqual(['picnic']);
    expect(titles(byMember.get('cleo'))).toEqual(['picnic']);
    expect(titles(byMember.get('ada'))).toEqual(['piano']);
    expect(other).toEqual([]);
  });

  it('keeps a calendar assigned to one person in that column only', () => {
    const members = [
      member('ada', 'calendar.ada'),
      member('ben', 'calendar.ben'),
    ];
    const practice = event({ id: 'practice', calendarId: 'calendar.ada' });

    const { byMember, other } = groupFamilyEvents([practice], members, new Date(`${DAY}T12:00:00`));

    expect(titles(byMember.get('ada'))).toEqual(['practice']);
    expect(titles(byMember.get('ben'))).toEqual([]);
    expect(other).toEqual([]);
  });

  it('leaves an unassigned calendar in other', () => {
    const members = [
      member('ada', 'calendar.ada'),
      member('ben', undefined),
    ];
    const school = event({ id: 'assembly', calendarId: 'calendar.school' });

    const { byMember, other } = groupFamilyEvents([school], members, new Date(`${DAY}T12:00:00`));

    expect(titles(byMember.get('ada'))).toEqual([]);
    expect(titles(byMember.get('ben'))).toEqual([]);
    expect(titles(other)).toEqual(['assembly']);
  });

  it('lists the same event once when a person links that calendar twice and the feed repeats it', () => {
    const members = [
      member('ada', 'calendar.family', ['calendar.family', 'calendar.family']),
      member('ben', 'calendar.ben', ['calendar.family']),
    ];
    const picnic = event({ id: 'picnic', calendarId: 'calendar.family', start: `${DAY}T15:00:00` });
    const repeat = { ...picnic };

    const { byMember, other } = groupFamilyEvents(
      [picnic, repeat, picnic],
      members,
      new Date(`${DAY}T12:00:00`),
    );

    expect(titles(byMember.get('ada'))).toEqual(['picnic']);
    expect(titles(byMember.get('ben'))).toEqual(['picnic']);
    expect(other).toEqual([]);
  });

  it('keeps two different events on a shared calendar, in start order, in each column', () => {
    const members = [
      member('ada', 'calendar.family'),
      member('ben', 'calendar.ben', ['calendar.family']),
    ];
    const later = event({ id: 'dinner', calendarId: 'calendar.family', start: `${DAY}T18:00:00` });
    const earlier = event({ id: 'lunch', calendarId: 'calendar.family', start: `${DAY}T12:00:00` });

    const { byMember } = groupFamilyEvents([later, earlier], members, new Date(`${DAY}T08:00:00`));

    expect(titles(byMember.get('ada'))).toEqual(['lunch', 'dinner']);
    expect(titles(byMember.get('ben'))).toEqual(['lunch', 'dinner']);
  });

  it('ignores events that start on another day', () => {
    const members = [member('ada', 'calendar.ada'), member('ben', 'calendar.ada')];
    const tomorrow = event({
      id: 'tomorrow',
      calendarId: 'calendar.ada',
      start: '2026-12-08T15:00:00',
    });

    const { byMember, other } = groupFamilyEvents([tomorrow], members, new Date(`${DAY}T12:00:00`));

    expect(titles(byMember.get('ada'))).toEqual([]);
    expect(titles(byMember.get('ben'))).toEqual([]);
    expect(other).toEqual([]);
  });
});
