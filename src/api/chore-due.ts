/**
 * SPA view of lib/chore-due.cjs. The add-on server, voice endpoints, and
 * MCP tools require the same file.
 */
import {
  choreDayStatus as choreDayStatusJs,
  choreWeekStart as choreWeekStartJs,
  coveringCompletions as coveringCompletionsJs,
  frequencyOf as frequencyOfJs,
  normalizeWeekStartsOn as normalizeWeekStartsOnJs,
} from '../../lib/chore-due.cjs';
import type { Chore } from '../types/family';

type ChoreSchedule = { id: string; frequency?: Chore['frequency'] };
type CompletionLike = {
  chore_id?: string;
  member_id?: string;
  completed_at?: string;
  by?: string;
};

export type ChoreDayState = 'due' | 'done' | 'retired';

export interface ChoreDayStatus {
  state: ChoreDayState;
  due: boolean;
}

export function normalizeWeekStartsOn(value: unknown): 0 | 1 {
  return normalizeWeekStartsOnJs(value);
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
