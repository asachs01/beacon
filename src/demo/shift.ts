/**
 * Shift frozen Rivera fixtures onto the calendar week the user opens.
 *
 * Docs screenshots freeze the clock to DEMO_INSTANT, so the offset is 0 and
 * the June 2026 dates stay put. Runtime Try Demo uses the real clock — without
 * this shift the current week looks empty.
 */
import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek } from 'date-fns';
import type { CalendarEvent, ForecastDay } from '../types';
import type { MealPlanEntry } from '../types/meals';
import type { ChoreCompletion, RoutineTaskCompletion, Streak } from '../types/family';
import {
  DEMO_COMPLETIONS,
  DEMO_DAY,
  DEMO_EVENTS,
  DEMO_FORECAST,
  DEMO_MEALS,
  DEMO_ROUTINE_COMPLETIONS,
  DEMO_SETTINGS,
  DEMO_STREAKS,
} from './fixtures';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})(.*)$/;

/** Days to add so DEMO_DAY's week lines up with `now`'s week (same weekStartsOn). */
export function demoWeekOffset(now: Date = new Date()): number {
  const weekStartsOn = (DEMO_SETTINGS.weekStartsOn ?? 0) as 0 | 1;
  const demoWeekStart = startOfWeek(parseISO(DEMO_DAY), { weekStartsOn });
  const currentWeekStart = startOfWeek(now, { weekStartsOn });
  return differenceInCalendarDays(currentWeekStart, demoWeekStart);
}

/** Shift a YYYY-MM-DD key or an ISO datetime, preserving the time/offset suffix. */
export function shiftDemoTimestamp(value: string, offsetDays: number): string {
  if (offsetDays === 0) return value;
  const match = value.match(DATE_PREFIX);
  if (!match) return value;
  const shifted = format(addDays(parseISO(match[1]), offsetDays), 'yyyy-MM-dd');
  if (DATE_ONLY.test(value)) return shifted;
  return `${shifted}${match[2]}`;
}

export function getDemoEvents(now: Date = new Date()): CalendarEvent[] {
  const offset = demoWeekOffset(now);
  if (offset === 0) return DEMO_EVENTS;
  return DEMO_EVENTS.map((event) => ({
    ...event,
    start: shiftDemoTimestamp(event.start, offset),
    end: shiftDemoTimestamp(event.end, offset),
  }));
}

export function getDemoForecast(now: Date = new Date()): ForecastDay[] {
  const offset = demoWeekOffset(now);
  if (offset === 0) return DEMO_FORECAST;
  return DEMO_FORECAST.map((day) => ({
    ...day,
    date: shiftDemoTimestamp(day.date, offset),
  }));
}

export function getDemoMeals(now: Date = new Date()): MealPlanEntry[] {
  const offset = demoWeekOffset(now);
  if (offset === 0) return DEMO_MEALS;
  return DEMO_MEALS.map((meal) => ({
    ...meal,
    date: shiftDemoTimestamp(meal.date, offset),
  }));
}

export function getDemoCompletions(now: Date = new Date()): ChoreCompletion[] {
  const offset = demoWeekOffset(now);
  if (offset === 0) return DEMO_COMPLETIONS;
  return DEMO_COMPLETIONS.map((row) => ({
    ...row,
    completed_at: shiftDemoTimestamp(row.completed_at, offset),
  }));
}

export function getDemoStreaks(now: Date = new Date()): Streak[] {
  const offset = demoWeekOffset(now);
  if (offset === 0) return DEMO_STREAKS;
  return DEMO_STREAKS.map((row) => ({
    ...row,
    last_completed: shiftDemoTimestamp(row.last_completed, offset),
  }));
}

export function getDemoRoutineCompletions(now: Date = new Date()): RoutineTaskCompletion[] {
  const offset = demoWeekOffset(now);
  if (offset === 0) return DEMO_ROUTINE_COMPLETIONS;
  return DEMO_ROUTINE_COMPLETIONS.map((row) => ({
    ...row,
    completed_at: shiftDemoTimestamp(row.completed_at, offset),
  }));
}
