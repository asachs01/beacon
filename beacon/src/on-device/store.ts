/**
 * On-device persistence for structured Beacon keys.
 * Uses localStorage for JSON (same keys as beacon-store / FamilyStore) and
 * IndexedDB for oversized payloads. Never calls /beacon-data or /api/*.
 */

import { idbDeleteJson, idbGetJson, idbSetJson } from './idb';
import { isValidIcsFeedUrl } from './ics-url';
import { isOnDeviceMode } from './mode';

/** Same key as `ics-feeds.ts` — kept local to avoid a circular import. */
const ICS_FEEDS_IMPORT_KEY = 'beacon-ics-feeds';

/** Keys seeded and included in on-device JSON backups. */
export const ON_DEVICE_JSON_KEYS = [
  'beacon_family_members',
  'beacon_chores',
  'beacon_completions',
  'beacon_streaks',
  'beacon_routines',
  'beacon_routine_completions',
  'beacon_meal_plans',
  'beacon_recipes',
  'beacon-local-tasks',
  'beacon-local-task-lists',
  'beacon-local-events',
  'beacon-settings',
  'beacon-ics-feeds',
  'beacon-ics-cache',
  'beacon-on-device-weather-location',
  'beacon-on-device-weather-cache',
  'beacon-on-device-screensaver-index',
  'beacon-countdown-events',
  'beacon-dashboard-layout',
  'beacon-on-device-pin-vault',
] as const;

export type OnDeviceJsonKey = (typeof ON_DEVICE_JSON_KEYS)[number];

const IDB_JSON_PREFIX = 'json:';

export function isOnDeviceStoreActive(): boolean {
  return isOnDeviceMode();
}

export function loadOnDeviceSync<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    /* ignore */
  }
  return fallback;
}

export async function loadOnDeviceData<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    /* fall through */
  }
  try {
    const fromIdb = await idbGetJson<T>(`${IDB_JSON_PREFIX}${key}`);
    if (fromIdb !== null && fromIdb !== undefined) {
      try {
        localStorage.setItem(key, JSON.stringify(fromIdb));
      } catch {
        /* quota — keep IDB as source */
      }
      return fromIdb;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

export async function saveOnDeviceData<T>(key: string, data: T): Promise<void> {
  const serialized = JSON.stringify(data);
  try {
    localStorage.setItem(key, serialized);
  } catch {
    // localStorage full — fall back to IndexedDB only
    await idbSetJson(`${IDB_JSON_PREFIX}${key}`, data);
    return;
  }
  // Mirror large-ish payloads to IDB for durability across WebView clears
  if (serialized.length > 50_000) {
    try {
      await idbSetJson(`${IDB_JSON_PREFIX}${key}`, data);
    } catch {
      /* best-effort */
    }
  }
}

export async function removeOnDeviceData(key: string): Promise<void> {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
  try {
    await idbDeleteJson(`${IDB_JSON_PREFIX}${key}`);
  } catch {
    /* ignore */
  }
}

/** Snapshot every known on-device JSON key for backup. */
export async function exportOnDeviceJsonState(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const key of ON_DEVICE_JSON_KEYS) {
    const value = await loadOnDeviceData<unknown>(key, null);
    if (value !== null) out[key] = value;
  }
  return out;
}

export interface SanitizedIcsFeed {
  id: string;
  name: string;
  url: string;
  color: string;
}

/** Keep only ICS feeds whose URLs pass `isValidIcsFeedUrl`. */
export function sanitizeIcsFeedsForImport(value: unknown): SanitizedIcsFeed[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row): SanitizedIcsFeed[] => {
    if (!row || typeof row !== 'object') return [];
    const feed = row as Partial<SanitizedIcsFeed>;
    if (typeof feed.id !== 'string' || !feed.id) return [];
    if (typeof feed.name !== 'string') return [];
    if (typeof feed.url !== 'string' || !isValidIcsFeedUrl(feed.url)) return [];
    if (typeof feed.color !== 'string' || !feed.color) return [];
    return [{ id: feed.id, name: feed.name, url: feed.url.trim(), color: feed.color }];
  });
}

/** Replace on-device JSON keys from a backup object. Unknown keys are ignored. */
export async function importOnDeviceJsonState(state: Record<string, unknown>): Promise<void> {
  const allowed = new Set<string>(ON_DEVICE_JSON_KEYS);
  for (const [key, value] of Object.entries(state)) {
    if (!allowed.has(key)) continue;
    if (value === undefined) continue;
    if (key === ICS_FEEDS_IMPORT_KEY) {
      await saveOnDeviceData(key, sanitizeIcsFeedsForImport(value));
      continue;
    }
    await saveOnDeviceData(key, value);
  }
}
