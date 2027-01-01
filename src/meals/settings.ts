/**
 * Meal slot visibility and display-label overrides (#399).
 * Storage and Mealie/MCP keep the fixed MealType ids; only UI labels and
 * which slots render on the Menu card vs Meals page change.
 */
import { MEAL_TYPES, type MealType } from '../types/meals';

const LABEL_MAX = 40;

export type MealTypeLabels = Partial<Record<MealType, string>>;

export function isMealType(value: unknown): value is MealType {
  return typeof value === 'string' && (MEAL_TYPES as readonly string[]).includes(value);
}

export function normalizeHiddenMealTypes(value: unknown): MealType[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<MealType>();
  const out: MealType[] = [];
  for (const entry of value) {
    if (!isMealType(entry) || seen.has(entry)) continue;
    seen.add(entry);
    out.push(entry);
  }
  return out;
}

export function normalizeMealTypeLabels(value: unknown): MealTypeLabels {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: MealTypeLabels = {};
  for (const type of MEAL_TYPES) {
    const raw = (value as Record<string, unknown>)[type];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().slice(0, LABEL_MAX);
    if (trimmed) out[type] = trimmed;
  }
  return out;
}

export function visibleMealTypes(hidden: readonly MealType[] | undefined): MealType[] {
  const blocked = new Set(hidden ?? []);
  return MEAL_TYPES.filter((type) => !blocked.has(type));
}

export function resolveMealTypeLabel(
  type: MealType,
  labels: MealTypeLabels | undefined,
  fallback: string,
): string {
  const custom = labels?.[type]?.trim();
  return custom || fallback;
}
