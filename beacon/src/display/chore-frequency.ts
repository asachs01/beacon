import type { TranslationKey } from '../i18n';
import type { Chore } from '../types/family';
import { normalizeDaysOfWeek } from '../api/chore-due';
import { formatChoreDays } from './chore-days';
import type { Locale } from 'date-fns';

/** i18n key for a chore's stored frequency. */
export function choreFrequencyKey(frequency: Chore['frequency']): TranslationKey {
  if (frequency === 'weekly') return 'chores.weekly';
  if (frequency === 'once') return 'chores.oneTime';
  return 'chores.daily';
}

/**
 * Show a badge when the chore is not plain daily-every-day — Weekly, One-time,
 * or a daily chore limited to specific weekdays.
 */
export function shouldShowChoreFrequencyBadge(
  chore: Pick<Chore, 'frequency' | 'daysOfWeek'>,
): boolean {
  if (chore.frequency !== 'daily') return true;
  const days = normalizeDaysOfWeek(chore.daysOfWeek);
  return days.length > 0 && days.length < 7;
}

/** "Weekly" or "Daily · Mon, Wed" for the chore card meta row. */
export function formatChoreFrequencyBadge(
  chore: Pick<Chore, 'frequency' | 'daysOfWeek'>,
  t: (key: TranslationKey) => string,
  locale: Locale,
  weekStartsOn: number,
): string {
  const label = t(choreFrequencyKey(chore.frequency));
  const days = formatChoreDays(chore.daysOfWeek, locale, weekStartsOn);
  return days ? `${label} · ${days}` : label;
}
