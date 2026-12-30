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
/** Preferences only (enabled + selected ids). Never event payloads. */
const DEVICE_CALENDAR_SETTINGS_IMPORT_KEY = 'beacon-device-calendar-settings';
const DIRECT_CALENDAR_SETTINGS_IMPORT_KEY = 'beacon-direct-calendar-settings';

/** Inline sanitizer — avoid importing calendar-sources (circular with store). */
function sanitizeDeviceCalendarSettingsImport(value: unknown): {
  enabled: boolean;
  selectedIds: string[];
  colorOverrides: Record<string, string>;
} {
  if (!value || typeof value !== 'object') {
    return { enabled: false, selectedIds: [], colorOverrides: {} };
  }
  const raw = value as {
    enabled?: unknown;
    selectedIds?: unknown;
    colorOverrides?: unknown;
  };
  const selectedIds = Array.isArray(raw.selectedIds)
    ? raw.selectedIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const colorOverrides: Record<string, string> = {};
  if (raw.colorOverrides && typeof raw.colorOverrides === 'object') {
    for (const [key, color] of Object.entries(raw.colorOverrides as Record<string, unknown>)) {
      if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) {
        colorOverrides[key] = color;
      }
    }
  }
  return {
    enabled: raw.enabled === true,
    selectedIds: [...new Set(selectedIds)],
    colorOverrides,
  };
}

function sanitizeDirectProviderImport(value: unknown): {
  connected: boolean;
  accountLabel: string;
  selectedIds: string[];
  colorOverrides: Record<string, string>;
  hideDuplicateWarning: boolean;
} {
  if (!value || typeof value !== 'object') {
    return { connected: false, accountLabel: '', selectedIds: [], colorOverrides: {}, hideDuplicateWarning: false };
  }
  const raw = value as Record<string, unknown>;
  const selectedIds = Array.isArray(raw.selectedIds)
    ? raw.selectedIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const colorOverrides: Record<string, string> = {};
  if (raw.colorOverrides && typeof raw.colorOverrides === 'object') {
    for (const [key, color] of Object.entries(raw.colorOverrides as Record<string, unknown>)) {
      if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) colorOverrides[key] = color;
    }
  }
  return {
    connected: raw.connected === true,
    accountLabel: typeof raw.accountLabel === 'string' ? raw.accountLabel.slice(0, 200) : '',
    selectedIds: [...new Set(selectedIds)],
    colorOverrides,
    hideDuplicateWarning: raw.hideDuplicateWarning === true,
  };
}

function sanitizeDirectCalendarSettingsImport(value: unknown) {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    icloud: sanitizeDirectProviderImport(raw.icloud),
    google: sanitizeDirectProviderImport(raw.google),
    microsoft: sanitizeDirectProviderImport(raw.microsoft),
  };
}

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
  // Opt-in + selected calendar ids only — OS event data is never stored here.
  'beacon-device-calendar-settings',
  // Direct sign-in prefs only — tokens and event caches are never stored here.
  'beacon-direct-calendar-settings',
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
    if (key === DEVICE_CALENDAR_SETTINGS_IMPORT_KEY) {
      await saveOnDeviceData(key, sanitizeDeviceCalendarSettingsImport(value));
      continue;
    }
    if (key === DIRECT_CALENDAR_SETTINGS_IMPORT_KEY) {
      await saveOnDeviceData(key, sanitizeDirectCalendarSettingsImport(value));
      continue;
    }
    await saveOnDeviceData(key, value);
  }
}
