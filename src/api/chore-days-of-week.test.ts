import { describe, expect, it } from 'vitest';
import { advanceStreak } from './date-keys';
import {
  choreDayStatus,
  coveringCompletions,
  isOnChart,
  isRestDayFor,
  isScheduledOn,
  normalizeDaysOfWeek,
} from './chore-due';
import type { Chore, ChoreCompletion, Streak } from '../types/family';

/** 2026-03-08 is a Sunday; 03-09 Monday … 03-14 Saturday; 03-17 is the next Tuesday. */
const SUN = '2026-03-08';
const MON = '2026-03-09';
const TUE = '2026-03-10';
const WED = '2026-03-11';
const FRI = '2026-03-13';
const SAT = '2026-03-14';
const NEXT_TUE = '2026-03-17';

function chore(overrides: Partial<Chore> = {}): Chore {
  return {
    id: 'trash',
    name: 'Trash',
    assigned_to: ['ada'],
    frequency: 'daily',
    value_cents: 0,
    ...overrides,
  };
}

/** Noon local time on a chore day, so the default midnight reset keeps it on that day. */
function doneOn(day: string, memberId = 'ada', choreId = 'trash'): ChoreCompletion {
  return { chore_id: choreId, member_id: memberId, completed_at: new Date(`${day}T12:00:00`).toISOString() };
}

function status(c: Chore, choreDay: string, completions: ChoreCompletion[] = []) {
  return choreDayStatus({ chore: c, choreDay, completions, memberId: 'ada', timeZone: null, resetTime: null });
}

describe('chore days of the week (#319)', () => {
  it('normalizes the day list and treats none as every day', () => {
    expect(normalizeDaysOfWeek([5, '1', 1, 9, -1, 'x', 3.5])).toEqual([1, 5]);
    expect(normalizeDaysOfWeek(undefined)).toEqual([]);
    expect(isScheduledOn(chore(), TUE)).toBe(true);
    expect(isScheduledOn(chore({ daysOfWeek: [] }), WED)).toBe(true);
    expect(isScheduledOn(chore({ daysOfWeek: [2] }), TUE)).toBe(true);
    expect(isScheduledOn(chore({ daysOfWeek: [2] }), WED)).toBe(false);
  });

  it('is due on its days and unscheduled on the others', () => {
    const trash = chore({ daysOfWeek: [2] });
    expect(status(trash, TUE).state).toBe('due');
    expect(status(trash, WED)).toEqual({ state: 'unscheduled', due: false });
    expect(isOnChart('unscheduled')).toBe(false);
    expect(isOnChart('due')).toBe(true);
    expect(isOnChart('done')).toBe(true);
    expect(isOnChart('retired')).toBe(false);
  });

  it('keeps chores without days exactly as before', () => {
    expect(status(chore(), WED).state).toBe('due');
    expect(status(chore(), WED, [doneOn(WED)]).state).toBe('done');
  });

  it('marks a scheduled day done and the next scheduled day due again', () => {
    const piano = chore({ daysOfWeek: [1, 3, 5] });
    expect(status(piano, MON, [doneOn(MON)]).state).toBe('done');
    expect(status(piano, TUE, [doneOn(MON)]).state).toBe('unscheduled');
    expect(status(piano, WED, [doneOn(MON)]).state).toBe('due');
  });

  it('does not let a completion on an unscheduled day cover a scheduled day', () => {
    // A weekly Saturday chore checked off on Friday (by voice or MCP before the
    // guard, or an old record) does not count for Saturday.
    const room = chore({ frequency: 'weekly', daysOfWeek: [6] });
    expect(status(room, SAT, [doneOn(FRI)]).state).toBe('due');
    expect(coveringCompletions({ chore: room, choreDay: SAT, completions: [doneOn(FRI)], memberId: 'ada' })).toEqual([]);
    expect(status(room, SAT, [doneOn(SAT)]).state).toBe('done');
  });

  it('keeps a weekly chore with days done for the rest of its week', () => {
    const room = chore({ frequency: 'weekly', daysOfWeek: [1, 6] });
    expect(status(room, SAT, [doneOn(MON)]).state).toBe('done');
    expect(status(room, '2026-03-16', [doneOn(MON)]).state).toBe('due');
  });

  it('still retires a one-time chore', () => {
    const once = chore({ frequency: 'once', daysOfWeek: [2] });
    expect(status(once, TUE).state).toBe('due');
    expect(status(once, TUE, [doneOn(TUE)]).state).toBe('done');
    expect(status(once, NEXT_TUE, [doneOn(TUE)]).state).toBe('retired');
    expect(status(once, WED, [doneOn(TUE)]).state).toBe('unscheduled');
  });

  it('finds rest days from a member’s daily and weekly chores only', () => {
    const chores = [
      chore({ id: 'piano', daysOfWeek: [1, 3, 5] }),
      chore({ id: 'bonus', frequency: 'once' }),
      chore({ id: 'bob', assigned_to: ['bob'] }),
    ];
    expect(isRestDayFor(chores, 'ada', TUE)).toBe(true);
    expect(isRestDayFor(chores, 'ada', WED)).toBe(false);
    // Bob has an every-day chore: no rest days. Nobody without chores has any.
    expect(isRestDayFor(chores, 'bob', TUE)).toBe(false);
    expect(isRestDayFor(chores, 'cy', TUE)).toBe(false);
    // One chore without days makes every day a working day.
    expect(isRestDayFor([...chores, chore({ id: 'bed' })], 'ada', TUE)).toBe(false);
  });
});

describe('streaks over rest days (#319)', () => {
  const chores = [chore({ id: 'piano', daysOfWeek: [1, 3, 5] })];
  const rest = (day: string) => isRestDayFor(chores, 'ada', day);
  const start: Streak = {
    member_id: 'ada',
    current: 4,
    longest: 4,
    last_completed: new Date(`${MON}T12:00:00`).toISOString(),
    last_chore_day: MON,
  };
  const at = (day: string) => new Date(`${day}T12:00:00`);

  it('carries the streak over a rest day', () => {
    const next = advanceStreak(start, at(WED), null, null, rest);
    expect(next.current).toBe(5);
    expect(next.longest).toBe(5);
    expect(next.last_chore_day).toBe(WED);
  });

  it('carries it over a weekend of rest days', () => {
    const friday = { ...start, last_chore_day: FRI, last_completed: at(FRI).toISOString() };
    expect(advanceStreak(friday, at('2026-03-16'), null, null, rest).current).toBe(5);
  });

  it('resets when a scheduled day in the gap was missed', () => {
    // Monday to Friday skips Wednesday, which was scheduled.
    expect(advanceStreak(start, at(FRI), null, null, rest).current).toBe(1);
  });

  it('works as before without a rest-day check', () => {
    expect(advanceStreak(start, at(WED), null, null).current).toBe(1);
    expect(advanceStreak(start, at(TUE), null, null).current).toBe(5);
    expect(advanceStreak(start, at(MON), null, null)).toBe(start);
  });

  it('never steps back past a week of rest days', () => {
    const old = { ...start, last_chore_day: SUN, last_completed: at(SUN).toISOString() };
    const alwaysRest = () => true;
    expect(advanceStreak(old, at('2026-03-15'), null, null, alwaysRest).current).toBe(5);
    expect(advanceStreak(old, at('2026-03-16'), null, null, alwaysRest).current).toBe(1);
  });
});
