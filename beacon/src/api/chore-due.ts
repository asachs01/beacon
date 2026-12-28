/**
 * SPA view of lib/chore-due.cjs. The add-on server, voice endpoints, and
 * MCP tools require the same file.
 */
import {
  choreDayStatus as choreDayStatusJs,
  choreWeekStart as choreWeekStartJs,
  coveringCompletions as coveringCompletionsJs,
  countCompletionsInPeriod as countCompletionsInPeriodJs,
  frequencyOf as frequencyOfJs,
  isRestDayFor as isRestDayForJs,
  isScheduledOn as isScheduledOnJs,
  maxCompletionsOf as maxCompletionsOfJs,
  normalizeDaysOfWeek as normalizeDaysOfWeekJs,
  normalizeMaxCompletions as normalizeMaxCompletionsJs,
  normalizeWeekStartsOn as normalizeWeekStartsOnJs,
  periodProgress as periodProgressJs,
} from '../../lib/chore-due.cjs';
import type { Chore } from '../types/family';

type ChoreSchedule = {
  id: string;
  frequency?: Chore['frequency'];
  daysOfWeek?: number[];
  max_completions?: number;
};
type CompletionLike = {
  chore_id?: string;
  member_id?: string;
  completed_at?: string;
  by?: string;
};

export type ChoreDayState = 'due' | 'done' | 'retired' | 'unscheduled';

/** `due` and `done` are on today's chart; `retired` and `unscheduled` are not. */
export function isOnChart(state: ChoreDayState): boolean {
  return state === 'due' || state === 'done';
}

export interface ChoreDayStatus {
  state: ChoreDayState;
  due: boolean;
}

export function normalizeWeekStartsOn(value: unknown): 0 | 1 {
  return normalizeWeekStartsOnJs(value);
}

/** Weekdays a chore runs on (0 Sunday–6 Saturday), sorted. Empty means every day. */
export function normalizeDaysOfWeek(value: unknown): number[] {
  return normalizeDaysOfWeekJs(value);
}

export function isScheduledOn(chore: Pick<Chore, 'daysOfWeek'> | null | undefined, choreDay: string): boolean {
  return isScheduledOnJs(chore, choreDay);
}

export function isRestDayFor(
  chores: ReadonlyArray<Pick<Chore, 'assigned_to' | 'frequency' | 'daysOfWeek'>>,
  memberId: string,
  choreDay: string,
): boolean {
  return isRestDayForJs(chores, memberId, choreDay);
}

export function frequencyOf(chore: Pick<Chore, 'frequency'> | null | undefined): Chore['frequency'] {
  return frequencyOfJs(chore);
}

export function choreWeekStart(choreDay: string, weekStartsOn?: unknown): string {
  return choreWeekStartJs(choreDay, weekStartsOn);
}

export function choreDayStatus(input: {
  chore: ChoreSchedule | null | undefined;
  choreDay: string;
  completions: readonly CompletionLike[];
  memberId: string | null;
  timeZone?: string | null;
  resetTime?: string | null;
  weekStartsOn?: unknown;
}): ChoreDayStatus {
  return choreDayStatusJs(input);
}

export function coveringCompletions<T extends CompletionLike>(input: {
  chore: ChoreSchedule | null | undefined;
  choreDay: string;
  completions: readonly T[];
  memberId: string | null;
  timeZone?: string | null;
  resetTime?: string | null;
  weekStartsOn?: unknown;
}): T[] {
  return coveringCompletionsJs(input) as T[];
}

export function countCompletionsInPeriod(input: {
  chore: ChoreSchedule | null | undefined;
  choreDay: string;
  completions: readonly CompletionLike[];
  memberId: string | null;
  timeZone?: string | null;
  resetTime?: string | null;
  weekStartsOn?: unknown;
}): number {
  return countCompletionsInPeriodJs(input);
}

export function maxCompletionsOf(
  chore: Pick<Chore, 'frequency' | 'max_completions'> | null | undefined,
): number {
  return maxCompletionsOfJs(chore);
}

export function normalizeMaxCompletions(
  frequency: Chore['frequency'] | null | undefined,
  value: unknown,
): number | undefined {
  return normalizeMaxCompletionsJs(frequency, value);
}

export function periodProgress(input: {
  chore: ChoreSchedule | null | undefined;
  choreDay: string;
  completions: readonly CompletionLike[];
  memberId: string | null;
  timeZone?: string | null;
  resetTime?: string | null;
  weekStartsOn?: unknown;
}): { count: number; max: number; done: boolean } {
  return periodProgressJs(input);
}
