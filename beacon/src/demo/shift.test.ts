import { describe, expect, it } from 'vitest';
import { format, parseISO, startOfWeek } from 'date-fns';
import { DEMO_DAY, DEMO_EVENTS, DEMO_SETTINGS } from './fixtures';
import {
  demoWeekOffset,
  getDemoEvents,
  getDemoForecast,
  getDemoMeals,
  shiftDemoTimestamp,
} from './shift';

describe('demo week shift', () => {
  it('preserves timestamps when the clock is on the fixture week', () => {
    const frozen = parseISO('2026-06-17T10:30:00-04:00');
    expect(demoWeekOffset(frozen)).toBe(0);
    expect(getDemoEvents(frozen)).toEqual(DEMO_EVENTS);
  });

  it('maps the fixture week onto an arbitrary current week (weekday-aligned)', () => {
    // Tuesday 30 Dec 2025 — a different year/week than DEMO_DAY.
    const now = new Date(2025, 11, 30, 15, 0, 0);
    const weekStartsOn = (DEMO_SETTINGS.weekStartsOn ?? 0) as 0 | 1;
    const offset = demoWeekOffset(now);
    expect(offset).not.toBe(0);

    const events = getDemoEvents(now);
    const currentWeekStart = startOfWeek(now, { weekStartsOn });
    const fixtureWeekStart = startOfWeek(parseISO(DEMO_DAY), { weekStartsOn });

    // Every fixture weekday lands on the same weekday of the current week.
    for (let i = 0; i < DEMO_EVENTS.length; i++) {
      const originalDay = DEMO_EVENTS[i].start.slice(0, 10);
      const shiftedDay = events[i].start.slice(0, 10);
      const originalOffset = Math.round(
        (parseISO(originalDay).getTime() - fixtureWeekStart.getTime()) / 86_400_000,
      );
      const shiftedOffset = Math.round(
        (parseISO(shiftedDay).getTime() - currentWeekStart.getTime()) / 86_400_000,
      );
      expect(shiftedOffset).toBe(originalOffset);
      // Time-of-day / zone suffix unchanged for timed events.
      expect(events[i].start.slice(10)).toBe(DEMO_EVENTS[i].start.slice(10));
    }
  });

  it('keeps a believable multi-member week on the current week', () => {
    const now = new Date(2026, 11, 30, 12, 0, 0); // Wed
    const events = getDemoEvents(now);
    const weekStartsOn = (DEMO_SETTINGS.weekStartsOn ?? 0) as 0 | 1;
    const weekStart = startOfWeek(now, { weekStartsOn });
    const weekKeys = new Set(
      Array.from({ length: 7 }, (_, i) => {
        const d = new Date(weekStart);
        d.setDate(d.getDate() + i);
        return format(d, 'yyyy-MM-dd');
      }),
    );

    const inWeek = events.filter((event) => weekKeys.has(event.start.slice(0, 10)));
    const calendars = new Set(inWeek.map((event) => event.calendarId));
    const daysWithEvents = new Set(inWeek.map((event) => event.start.slice(0, 10)));

    expect(inWeek.length).toBeGreaterThanOrEqual(8);
    expect(calendars.size).toBeGreaterThanOrEqual(4);
    expect(daysWithEvents.size).toBeGreaterThanOrEqual(5);
  });

  it('shifts forecast and meals with the same week offset', () => {
    const now = new Date(2026, 2, 11, 9, 0, 0); // Wed in March
    const offset = demoWeekOffset(now);
    const forecast = getDemoForecast(now);
    const meals = getDemoMeals(now);
    expect(forecast[0].date).toBe(shiftDemoTimestamp('2026-06-14', offset));
    expect(meals.some((meal) => meal.date === shiftDemoTimestamp(DEMO_DAY, offset))).toBe(true);
  });

  it('preserves time suffixes when shifting ISO datetimes', () => {
    expect(shiftDemoTimestamp('2026-06-17T09:00:00-04:00', 7)).toBe('2026-06-24T09:00:00-04:00');
    expect(shiftDemoTimestamp('2026-06-17T09:00:00', 7)).toBe('2026-06-24T09:00:00');
    expect(shiftDemoTimestamp('2026-06-17', 7)).toBe('2026-06-24');
  });
});
