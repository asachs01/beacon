import type { MealType } from '../types/meals';
import { getIngressBasePath, isAddOn } from '../utils/ha-env';

export interface MealieStatus {
  configured: boolean;
  ok: boolean;
  lastSyncAt: string | null;
  error?: string;
}

export interface MealieEntry {
  date: string;
  endDate?: string;
  meal_type: MealType;
  name: string;
  mealie_url?: string;
}

const MEAL_TYPES = new Set<MealType>(['Breakfast', 'Lunch', 'Dinner', 'Snack']);

/** True when this Mealie entry belongs on a calendar day. Dates compare as text. */
export function mealieEntryCoversDay(
  entry: { date: string; endDate?: string | null },
  day: string,
): boolean {
  if (entry.date === day) return true;
  if (!entry.endDate) return false;
  return entry.date <= day && day <= entry.endDate;
}

function apiBase(): string {
  try {
    return isAddOn() ? getIngressBasePath().replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export function mealieStatusUrl(): string {
  return `${apiBase()}/api/mealie/status`;
}

export function mealiePlanUrl(start: string, end: string): string {
  return `${apiBase()}/api/mealie/meal-plan?${new URLSearchParams({ start, end }).toString()}`;
}

function isMealType(value: unknown): value is MealType {
  return typeof value === 'string' && MEAL_TYPES.has(value as MealType);
}

/** Keep the display fields. Anything else in the payload, including a token, is dropped. */
export function coerceMealieEntry(value: unknown): MealieEntry | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.date !== 'string' || !isMealType(row.meal_type) || typeof row.name !== 'string' || !row.name.trim()) {
    return null;
  }
  const entry: MealieEntry = {
    date: row.date,
    meal_type: row.meal_type,
    name: row.name.trim(),
  };
  if (typeof row.endDate === 'string' && row.endDate >= row.date) entry.endDate = row.endDate;
  if (typeof row.mealie_url === 'string' && /^https?:\/\//i.test(row.mealie_url)) {
    entry.mealie_url = row.mealie_url;
  }
  return entry;
}

export function coerceMealieStatus(value: unknown): MealieStatus | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.configured !== 'boolean') return null;
  const status: MealieStatus = {
    configured: row.configured,
    ok: row.ok === true,
    lastSyncAt: typeof row.lastSyncAt === 'string' ? row.lastSyncAt : null,
  };
  if (typeof row.error === 'string' && row.error && !/bearer|password|mealie_token|authorization/i.test(row.error)) {
    status.error = row.error;
  }
  return status;
}
