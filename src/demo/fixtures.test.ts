import { describe, expect, it, vi, afterEach } from 'vitest';
import { format, parseISO } from 'date-fns';
import { installDemo } from './install';
import {
  DEMO_DAY,
  DEMO_EVENTS,
  DEMO_MEALS,
  DEMO_MEMBERS,
} from './fixtures';
import { getDemoEvents, shiftDemoTimestamp, demoWeekOffset } from './shift';

describe('docs screenshot fixtures', () => {
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('uses a fictional family and no contact details', () => {
    expect(DEMO_MEMBERS.map((member) => member.name)).toEqual(['Alex', 'Jordan', 'Sam', 'Riley']);
    const blob = JSON.stringify({ DEMO_EVENTS, DEMO_MEALS, DEMO_MEMBERS });
    expect(blob).not.toMatch(/@/);
    expect(blob).not.toMatch(/\d{3}-\d{3}-\d{4}/);
  });

  it('covers the frozen day with events and meals', () => {
    expect(DEMO_EVENTS.some((event) => event.start.startsWith(DEMO_DAY))).toBe(true);
    expect(DEMO_MEALS.filter((meal) => meal.date === DEMO_DAY).map((meal) => meal.meal_type)).toEqual([
      'Breakfast',
      'Lunch',
      'Dinner',
      'Snack',
    ]);
  });

  it('uses a single School all-day bar instead of duplicate per-child bars', () => {
    const school = DEMO_EVENTS.filter((event) => event.title === 'School');
    expect(school).toHaveLength(1);
    expect(school[0].calendarId).toBe('cal-family');
    expect(school[0].allDay).toBe(true);
  });

  it('seeds the stores the app reads on startup', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(parseISO('2026-06-17T10:30:00-04:00'));
    installDemo();
    const members = JSON.parse(localStorage.getItem('beacon_family_members') ?? '[]') as { name: string }[];
    const meals = JSON.parse(localStorage.getItem('beacon_meal_plans') ?? '[]') as { name: string }[];
    const settings = JSON.parse(localStorage.getItem('beacon-settings') ?? '{}') as { familyName: string };
    expect(members).toHaveLength(4);
    expect(meals.some((meal) => meal.name === 'Veggie tacos')).toBe(true);
    expect(settings.familyName).toBe('Rivera');
    expect(localStorage.getItem('beacon_ha_token')).toBeNull();
  });

  it('seeds meals onto the current week when Try Demo is opened later', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 30, 12, 0, 0));
    installDemo();
    const meals = JSON.parse(localStorage.getItem('beacon_meal_plans') ?? '[]') as { date: string; name: string }[];
    const todayKey = shiftDemoTimestamp(DEMO_DAY, demoWeekOffset(new Date()));
    expect(meals.some((meal) => meal.date === todayKey && meal.name === 'Veggie tacos')).toBe(true);
    expect(getDemoEvents(new Date()).some((event) => event.start.startsWith(format(new Date(), 'yyyy-MM-dd')))).toBe(true);
  });
});
