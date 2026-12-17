import { describe, expect, it } from 'vitest';
import { choreDayKey } from './date-keys';
import {
  choreDayStatus,
  choreWeekStart,
  type ChoreDayStatus,
} from './chore-due';
import type { Chore, ChoreCompletion } from '../types/family';

/**
 * 2026-03-08 is a Sunday. 2026-03-09T05:00:00Z is 22:00 that Sunday in
 * America/Phoenix (UTC-7) and already Monday in UTC.
 * 2026-03-09T10:30:00Z is 03:30 Monday Phoenix, before a 04:00 reset.
 * 2026-03-09T11:00:00Z is 04:00 Monday Phoenix.
 */
const SUNDAY_EVENING_PHOENIX = '2026-03-09T05:00:00.000Z';
const MONDAY_BEFORE_RESET = '2026-03-09T10:30:00.000Z';
const MONDAY_AT_RESET = '2026-03-09T11:00:00.000Z';
const SUNDAY_MORNING = '2026-03-08T17:00:00.000Z';
const ZONE = 'America/Phoenix';

function chore(frequency: Chore['frequency']): Chore {
  return {
    id: 'trash',
    name: 'Trash',
    assigned_to: ['ada'],
    frequency,
    value_cents: 0,
  };
}

function done(at: string, memberId = 'ada'): ChoreCompletion {
  return { chore_id: 'trash', member_id: memberId, completed_at: at };
}

function status(
  frequency: Chore['frequency'],
  choreDay: string,
  completions: ChoreCompletion[],
  extra: { resetTime?: string | null; weekStartsOn?: 0 | 1; memberId?: string | null } = {},
): ChoreDayStatus {
  return choreDayStatus({
    chore: chore(frequency),
    choreDay,
    completions,
    memberId: extra.memberId === undefined ? 'ada' : extra.memberId,
    timeZone: ZONE,
    resetTime: extra.resetTime,
    weekStartsOn: extra.weekStartsOn ?? 0,
  });
}

describe('choreDayStatus', () => {
  it('treats a chore with no completion history as due for every frequency', () => {
    for (const frequency of ['daily', 'weekly', 'once'] as const) {
      expect(status(frequency, '2026-03-08', [])).toEqual({ state: 'due', due: true });
    }
  });

  it('keeps daily done only on the chore day of the completion', () => {
    const completions = [done(SUNDAY_EVENING_PHOENIX)];
    expect(choreDayKey(SUNDAY_EVENING_PHOENIX, ZONE, null)).toBe('2026-03-08');
    expect(SUNDAY_EVENING_PHOENIX.slice(0, 10)).toBe('2026-03-09');
    expect(status('daily', '2026-03-08', completions)).toEqual({ state: 'done', due: false });
    expect(status('daily', '2026-03-09', completions)).toEqual({ state: 'due', due: true });
  });

  it('keeps a weekly completion done through the local week, not the UTC date', () => {
    const completions = [done(SUNDAY_EVENING_PHOENIX)];
    expect(choreWeekStart('2026-03-08', 1)).toBe('2026-03-02');
    expect(choreWeekStart('2026-03-09', 1)).toBe('2026-03-09');
    expect(status('weekly', '2026-03-08', completions, { weekStartsOn: 1 })).toEqual({
      state: 'done',
      due: false,
    });
    expect(status('weekly', '2026-03-09', completions, { weekStartsOn: 1 })).toEqual({
      state: 'due',
      due: true,
    });
  });

  it('rolls a weekly chore at the first reset of the next week', () => {
    const completions = [done(SUNDAY_MORNING)];
    const before = choreDayKey(MONDAY_BEFORE_RESET, ZONE, '04:00');
    const after = choreDayKey(MONDAY_AT_RESET, ZONE, '04:00');
    expect(before).toBe('2026-03-08');
    expect(after).toBe('2026-03-09');
    expect(status('weekly', before, completions, { resetTime: '04:00', weekStartsOn: 1 })).toEqual({
      state: 'done',
      due: false,
    });
    expect(status('weekly', after, completions, { resetTime: '04:00', weekStartsOn: 1 })).toEqual({
      state: 'due',
      due: true,
    });
  });

  it('uses Sunday when week start is unset and Monday when the setting says so', () => {
    expect(choreWeekStart('2026-03-08', 0)).toBe('2026-03-08');
    expect(choreWeekStart('2026-03-08', undefined)).toBe('2026-03-08');
    expect(choreWeekStart('2026-03-09', 0)).toBe('2026-03-08');
    expect(choreWeekStart('2026-03-09', 1)).toBe('2026-03-09');
  });

  it('retires a one-time chore after its completion chore day and shows it done that day', () => {
    const completions = [done(SUNDAY_EVENING_PHOENIX)];
    expect(status('once', '2026-03-08', completions)).toEqual({ state: 'done', due: false });
    expect(status('once', '2026-03-09', completions)).toEqual({ state: 'retired', due: false });
    expect(status('once', '2026-03-10', [])).toEqual({ state: 'due', due: true });
  });

  it('does not let another member\'s completion cover this assignment', () => {
    expect(status('weekly', '2026-03-08', [done(SUNDAY_EVENING_PHOENIX, 'bo')], { weekStartsOn: 1 }))
      .toEqual({ state: 'due', due: true });
  });
});
