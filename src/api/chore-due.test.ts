import { describe, expect, it } from 'vitest';
import { choreDayKey } from './date-keys';
import {
  choreDayStatus,
  choreWeekStart,
  countCompletionsInPeriod,
  maxCompletionsOf,
  normalizeMaxCompletions,
  periodProgress,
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

function chore(frequency: Chore['frequency'], maxCompletions?: number): Chore {
  return {
    id: 'trash',
    name: 'Trash',
    assigned_to: ['ada'],
    frequency,
    value_cents: 0,
    ...(maxCompletions != null ? { max_completions: maxCompletions } : {}),
  };
}

function done(at: string, memberId = 'ada'): ChoreCompletion {
  return { chore_id: 'trash', member_id: memberId, completed_at: at };
}

function status(
  frequency: Chore['frequency'],
  choreDay: string,
  completions: ChoreCompletion[],
  extra: {
    resetTime?: string | null;
    weekStartsOn?: 0 | 1;
    memberId?: string | null;
    maxCompletions?: number;
  } = {},
): ChoreDayStatus {
  return choreDayStatus({
    chore: chore(frequency, extra.maxCompletions),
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

  it('keeps a daily chore due until max_completions is reached', () => {
    const first = done(SUNDAY_MORNING);
    const second = done(SUNDAY_EVENING_PHOENIX);
    expect(status('daily', '2026-03-08', [first], { maxCompletions: 2 }))
      .toEqual({ state: 'due', due: true });
    expect(status('daily', '2026-03-08', [first, second], { maxCompletions: 2 }))
      .toEqual({ state: 'done', due: false });
  });

  it('keeps a weekly chore due until max_completions is reached in the week', () => {
    const monday = done('2026-03-09T18:00:00.000Z');
    const wednesday = done('2026-03-11T18:00:00.000Z');
    const friday = done('2026-03-13T18:00:00.000Z');
    expect(status('weekly', '2026-03-13', [monday], { weekStartsOn: 1, maxCompletions: 3 }))
      .toEqual({ state: 'due', due: true });
    expect(status('weekly', '2026-03-13', [monday, wednesday], { weekStartsOn: 1, maxCompletions: 3 }))
      .toEqual({ state: 'due', due: true });
    expect(status('weekly', '2026-03-13', [monday, wednesday, friday], { weekStartsOn: 1, maxCompletions: 3 }))
      .toEqual({ state: 'done', due: false });
  });

  it('ignores max_completions for once chores', () => {
    const completions = [done(SUNDAY_EVENING_PHOENIX)];
    expect(status('once', '2026-03-08', completions, { maxCompletions: 3 }))
      .toEqual({ state: 'done', due: false });
    expect(maxCompletionsOf(chore('once', 3))).toBe(1);
  });
});

describe('max_completions helpers', () => {
  it('normalizes blank and once values to undefined and treats <=1 as a single completion', () => {
    expect(normalizeMaxCompletions('daily', 1)).toBeUndefined();
    expect(normalizeMaxCompletions('daily', 0)).toBeUndefined();
    expect(normalizeMaxCompletions('daily', '')).toBeUndefined();
    expect(normalizeMaxCompletions('once', 5)).toBeUndefined();
    expect(normalizeMaxCompletions('weekly', 3)).toBe(3);
    expect(maxCompletionsOf(chore('daily'))).toBe(1);
    expect(maxCompletionsOf(chore('daily', 2))).toBe(2);
  });

  it('counts period completions for daily and weekly caps', () => {
    const daily = chore('daily', 2);
    const weekly = chore('weekly', 3);
    const input = {
      choreDay: '2026-03-08',
      completions: [done(SUNDAY_MORNING), done(SUNDAY_EVENING_PHOENIX)],
      memberId: 'ada',
      timeZone: ZONE,
      weekStartsOn: 0 as const,
    };
    expect(countCompletionsInPeriod({ ...input, chore: daily })).toBe(2);
    expect(periodProgress({ ...input, chore: daily })).toEqual({ count: 2, max: 2, done: true });
    expect(periodProgress({
      chore: weekly,
      choreDay: '2026-03-11',
      completions: [done(SUNDAY_MORNING)],
      memberId: 'ada',
      timeZone: ZONE,
      weekStartsOn: 0,
    })).toEqual({ count: 1, max: 3, done: false });
  });
});
