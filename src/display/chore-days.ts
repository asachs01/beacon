import { format, type Locale } from 'date-fns';
import { normalizeDaysOfWeek } from '../api/chore-due';

/** 2026-01-04 is a Sunday, so day `d` of that week is weekday `d`. */
const SUNDAY = new Date(2026, 0, 4);

function weekdayDate(day: number): Date {
  return new Date(SUNDAY.getFullYear(), SUNDAY.getMonth(), SUNDAY.getDate() + day);
}

/** Weekdays 0–6 in display order, starting on Settings → General → Week Starts On. */
export function weekdayOrder(weekStartsOn: number): number[] {
  const start = weekStartsOn === 1 ? 1 : 0;
  return Array.from({ length: 7 }, (_, i) => (start + i) % 7);
}

/** Short and full weekday names in the interface language. */
export function weekdayName(day: number, locale: Locale, style: 'short' | 'long' = 'short'): string {
  return format(weekdayDate(day), style === 'long' ? 'EEEE' : 'EEE', { locale });
}

/**
 * "Mon, Wed, Fri" in week order, or '' when the chore runs every day
 * (no days, or all seven).
 */
export function formatChoreDays(daysOfWeek: unknown, locale: Locale, weekStartsOn: number): string {
  const days = normalizeDaysOfWeek(daysOfWeek);
  if (days.length === 0 || days.length === 7) return '';
  return weekdayOrder(weekStartsOn)
    .filter((day) => days.includes(day))
    .map((day) => weekdayName(day, locale))
    .join(', ');
}

/** Days to save: sorted 0–6, or undefined for every day (none or all seven picked). */
export function choreDaysToSave(daysOfWeek: unknown): number[] | undefined {
  const days = normalizeDaysOfWeek(daysOfWeek);
  return days.length === 0 || days.length === 7 ? undefined : days;
}
