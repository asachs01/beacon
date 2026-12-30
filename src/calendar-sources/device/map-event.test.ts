import { describe, expect, it } from 'vitest';
import {
  dedupeDeviceEvents,
  mapNativeEventToBeacon,
  mutationToNativeTimes,
  parseBeaconDeviceEventId,
  recurrenceFromMutation,
  toBeaconDeviceEventId,
} from './map-event';
import { toDeviceCalendarId } from '../types';

describe('device calendar event mapping', () => {
  it('round-trips beacon device event ids with occurrence start', () => {
    const id = toBeaconDeviceEventId('evt-42', 1_700_000_000_000);
    expect(parseBeaconDeviceEventId(id)).toEqual({
      nativeEventId: 'evt-42',
      instanceStartMs: 1_700_000_000_000,
    });
  });

  it('maps timed and all-day native events into Beacon shape', () => {
    const cal = {
      id: toDeviceCalendarId('cal-1'),
      name: 'Family',
      color: '#3b82f6',
      readOnly: false,
    };
    const timed = mapNativeEventToBeacon({
      id: 'e1',
      calendarId: 'cal-1',
      title: 'Practice',
      description: null,
      location: 'Gym',
      startMs: Date.parse('2026-04-01T16:00:00'),
      endMs: Date.parse('2026-04-01T17:00:00'),
      seriesStartMs: Date.parse('2026-04-01T16:00:00'),
      allDay: false,
      timezone: 'America/New_York',
      isPartOfSeries: false,
      masterId: 'e1',
    }, cal);
    expect(timed.sourceKind).toBe('device');
    expect(timed.calendarId).toBe('device:cal-1');
    expect(timed.hasStableId).toBe(true);
    expect(timed.allDay).toBe(false);
    expect(timed.location).toBe('Gym');

    const allDay = mapNativeEventToBeacon({
      id: 'e2',
      calendarId: 'cal-1',
      title: 'Holiday',
      description: null,
      location: null,
      startMs: Date.parse('2026-04-09T00:00:00'),
      endMs: Date.parse('2026-04-10T00:00:00'),
      seriesStartMs: Date.parse('2026-04-02T00:00:00'),
      allDay: true,
      timezone: null,
      isPartOfSeries: true,
      masterId: 'e2',
    }, { ...cal, readOnly: true });
    expect(allDay.allDay).toBe(true);
    expect(allDay.readOnly).toBe(true);
    expect(allDay.isPartOfSeries).toBe(true);
    expect(allDay.seriesMasterId).toBe('e2');
    expect(allDay.seriesStartMs).toBe(Date.parse('2026-04-02T00:00:00'));
    expect(allDay.start).toBe('2026-04-09');
    expect(timed.seriesMasterId).toBeUndefined();
  });

  it('dedupes identical occurrence rows', () => {
    const base = mapNativeEventToBeacon({
      id: 'e1',
      calendarId: 'cal-1',
      title: 'A',
      description: null,
      location: null,
      startMs: 1000,
      endMs: 2000,
      seriesStartMs: 1000,
      allDay: false,
      timezone: null,
      isPartOfSeries: false,
      masterId: 'e1',
    }, {
      id: 'device:cal-1',
      name: 'A',
      color: '#000000',
      readOnly: false,
    });
    expect(dedupeDeviceEvents([base, { ...base }])).toHaveLength(1);
  });

  it('converts mutation payloads to native epoch times', () => {
    const timed = mutationToNativeTimes({
      summary: 'X',
      start_date_time: '2026-04-01T09:00:00',
      end_date_time: '2026-04-01T10:00:00',
    });
    expect(timed.allDay).toBe(false);
    expect(timed.endMs - timed.startMs).toBe(60 * 60 * 1000);

    const allDay = mutationToNativeTimes({
      summary: 'Y',
      start_date: '2026-04-01',
      end_date: '2026-04-01',
    });
    expect(allDay.allDay).toBe(true);
    expect(allDay.endMs).toBeGreaterThan(allDay.startMs);
  });

  it('builds recurrence rules only when frequency is set', () => {
    expect(recurrenceFromMutation({ summary: 'x', recurrence: 'none' })).toBeUndefined();
    expect(recurrenceFromMutation({
      summary: 'x',
      recurrence: 'weekly',
      recurrenceEnd: '2026-12-31',
    })).toMatchObject({ frequency: 'weekly', interval: 1 });
  });
});
