import { describe, expect, it, vi } from 'vitest';
import type { CalendarEvent, CalendarInfo } from '../types';
import {
  assertCanRelocateEvent,
  assertWritableCalendarTarget,
  calendarsSelectableInEventModal,
  relocateEventAcrossCalendars,
} from './event-relocate';

const writable: CalendarInfo = {
  id: 'device:a',
  name: 'Personal',
  color: '#3b82f6',
  readOnly: false,
  sourceKind: 'device',
};
const readOnly: CalendarInfo = {
  id: 'device:b',
  name: 'Holidays',
  color: '#ef4444',
  readOnly: true,
  sourceKind: 'device',
};
const ics: CalendarInfo = {
  id: 'ics:1',
  name: 'School ICS',
  color: '#10b981',
  readOnly: true,
  sourceKind: 'ics',
};

function event(partial: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: 'device-ev:1:1000',
    title: 'Practice',
    start: '2026-04-01T16:00:00',
    end: '2026-04-01T17:00:00',
    allDay: false,
    calendarId: 'device:a',
    calendarName: 'Personal',
    color: '#3b82f6',
    sourceKind: 'device',
    hasStableId: true,
    ...partial,
  };
}

describe('calendarsSelectableInEventModal', () => {
  it('hides read-only calendars when creating', () => {
    expect(calendarsSelectableInEventModal([writable, readOnly, ics], null).map((c) => c.id)).toEqual([
      'device:a',
    ]);
  });

  it('only offers the current calendar when editing a signed-in event', () => {
    const googleCal: CalendarInfo = {
      id: 'google:primary',
      name: 'Personal',
      color: '#3b82f6',
      readOnly: false,
      sourceKind: 'google',
    };
    const other: CalendarInfo = {
      id: 'microsoft:cal',
      name: 'Work',
      color: '#0078d4',
      readOnly: false,
      sourceKind: 'microsoft',
    };
    const editing = event({
      id: 'google-ev:1',
      calendarId: 'google:primary',
      sourceKind: 'google',
    });
    expect(
      calendarsSelectableInEventModal([googleCal, other, writable], editing).map((c) => c.id),
    ).toEqual(['google:primary']);
  });

  it('only offers the current calendar when editing a device event', () => {
    const editing = event({ calendarId: 'device:a' });
    expect(
      calendarsSelectableInEventModal([writable, readOnly, ics], editing).map((c) => c.id),
    ).toEqual(['device:a']);

    const onReadOnly = event({ calendarId: 'device:b', readOnly: true });
    expect(
      calendarsSelectableInEventModal([writable, readOnly, ics], onReadOnly).map((c) => c.id),
    ).toEqual(['device:b']);
  });

  it('keeps the current calendar when editing a non-device event but still hides other read-only targets', () => {
    const localWritable: CalendarInfo = {
      id: 'local:1',
      name: 'Beacon',
      color: '#10b981',
      readOnly: false,
      sourceKind: 'local',
    };
    const editing = event({
      id: 'local-1',
      calendarId: 'local:1',
      sourceKind: 'local',
    });
    expect(
      calendarsSelectableInEventModal([localWritable, writable, readOnly, ics], editing).map((c) => c.id),
    ).toEqual(['local:1', 'device:a']);
  });
});

describe('assertWritableCalendarTarget / assertCanRelocateEvent', () => {
  it('rejects read-only and ICS destinations', () => {
    expect(() => assertWritableCalendarTarget([writable, readOnly, ics], 'device:b')).toThrow(
      /read-only/i,
    );
    expect(() => assertWritableCalendarTarget([writable, readOnly, ics], 'ics:1')).toThrow(
      /read-only/i,
    );
    expect(assertWritableCalendarTarget([writable, readOnly, ics], 'device:a').id).toBe('device:a');
  });

  it('blocks moving any device event across calendars', () => {
    const series = event({ isPartOfSeries: true, seriesMasterId: 'master-1' });
    expect(() => assertCanRelocateEvent(series, 'device:other')).toThrow(/Device-calendar events can't be moved/i);
    expect(() => assertCanRelocateEvent(series, 'device:a')).not.toThrow();
    expect(() => assertCanRelocateEvent(event({ isPartOfSeries: false }), 'device:other')).toThrow(
      /guests and reminders/i,
    );
  });

  it('blocks moving any signed-in event across calendars', () => {
    const google = event({
      id: 'google-ev:1',
      calendarId: 'google:primary',
      calendarName: 'Personal',
      sourceKind: 'google',
      isPartOfSeries: false,
    });
    expect(() => assertCanRelocateEvent(google, 'google:other')).toThrow(
      /Signed-in calendar events can't be moved/i,
    );
    expect(() => assertCanRelocateEvent(google, 'google:primary')).not.toThrow();
    expect(() => assertCanRelocateEvent(
      event({
        id: 'icloud-ev:1',
        calendarId: 'icloud:home',
        sourceKind: 'icloud',
        isPartOfSeries: true,
        seriesMasterId: 'series',
      }),
      'microsoft:cal',
    )).toThrow(/guests and reminders/i);
  });
});

describe('relocateEventAcrossCalendars', () => {
  it('creates before deleting so a failed create preserves the original', async () => {
    const order: string[] = [];
    const create = vi.fn(async () => {
      order.push('create');
      throw new Error('destination rejected');
    });
    const remove = vi.fn(async () => {
      order.push('delete');
    });

    await expect(
      relocateEventAcrossCalendars({
        fromCalendarId: 'device:a',
        toCalendarId: 'ics:1',
        eventId: 'ev-1',
        create,
        remove,
      }),
    ).rejects.toThrow(/destination rejected/);

    expect(order).toEqual(['create']);
    expect(remove).not.toHaveBeenCalled();
  });

  it('deletes only after a successful create', async () => {
    const order: string[] = [];
    await relocateEventAcrossCalendars({
      fromCalendarId: 'device:a',
      toCalendarId: 'device:c',
      eventId: 'ev-1',
      create: async () => {
        order.push('create');
      },
      remove: async () => {
        order.push('delete');
      },
    });
    expect(order).toEqual(['create', 'delete']);
  });
});
