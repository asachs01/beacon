export function normalizeWeekStartsOn(value: unknown): 0 | 1;

export function frequencyOf(chore: unknown): 'daily' | 'weekly' | 'once';

export function choreWeekStart(choreDay: string, weekStartsOn?: unknown): string;

export function weekStartsOnFromSettings(settings: unknown): 0 | 1;

export function readStoredWeekStartsOn(dataDir: string): Promise<0 | 1>;

export function resolveWeekStartsOn(deps?: {
  weekStartsOn?: unknown;
  readWeekStartsOn?: () => Promise<unknown> | unknown;
  dataDir?: string;
}): Promise<0 | 1>;

export interface ChoreDayStatus {
  state: 'due' | 'done' | 'retired';
  due: boolean;
}

export interface ChoreDayInput {
  chore?: { id?: string; frequency?: string; daysOfWeek?: number[] } | null;
  choreDay?: string;
  completions?: unknown;
  memberId?: string | null;
  timeZone?: string | null;
  resetTime?: string | null;
  weekStartsOn?: unknown;
}

export function choreDayStatus(input: ChoreDayInput): ChoreDayStatus;

export function coveringCompletions(input: ChoreDayInput): Array<{
  chore_id?: string;
  member_id?: string;
  completed_at?: string;
  by?: string;
}>;

export function countCompletionsInPeriod(input: ChoreDayInput): number;
