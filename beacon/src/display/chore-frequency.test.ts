import { describe, expect, it } from 'vitest';
import { enUS } from 'date-fns/locale';
import {
  choreFrequencyKey,
  formatChoreFrequencyBadge,
  shouldShowChoreFrequencyBadge,
} from './chore-frequency';

describe('chore frequency badge', () => {
  it('maps frequency to translation keys', () => {
    expect(choreFrequencyKey('daily')).toBe('chores.daily');
    expect(choreFrequencyKey('weekly')).toBe('chores.weekly');
    expect(choreFrequencyKey('once')).toBe('chores.oneTime');
  });

  it('hides the badge for plain daily chores', () => {
    expect(shouldShowChoreFrequencyBadge({ frequency: 'daily' })).toBe(false);
    expect(shouldShowChoreFrequencyBadge({ frequency: 'daily', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] })).toBe(false);
  });

  it('shows the badge for weekly, one-time, and day-limited chores', () => {
    expect(shouldShowChoreFrequencyBadge({ frequency: 'weekly' })).toBe(true);
    expect(shouldShowChoreFrequencyBadge({ frequency: 'once' })).toBe(true);
    expect(shouldShowChoreFrequencyBadge({ frequency: 'daily', daysOfWeek: [1, 3, 5] })).toBe(true);
  });

  it('formats weekly and day-limited labels without middot or pipe separators', () => {
    const t = (key: string) => {
      if (key === 'chores.weekly') return 'Weekly';
      if (key === 'chores.daily') return 'Daily';
      if (key === 'chores.oneTime') return 'One-time';
      return key;
    };
    expect(formatChoreFrequencyBadge({ frequency: 'weekly' }, t, enUS, 0)).toBe('Weekly');
    expect(
      formatChoreFrequencyBadge({ frequency: 'daily', daysOfWeek: [1, 3] }, t, enUS, 0),
    ).toBe('Daily Mon, Wed');
    expect(
      formatChoreFrequencyBadge({ frequency: 'daily', daysOfWeek: [1, 3] }, t, enUS, 0),
    ).not.toMatch(/[·|]/);
  });
});
