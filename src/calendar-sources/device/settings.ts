/**
 * User preferences for on-device OS calendars.
 *
 * Only the opt-in flag, selected calendar ids, and color overrides are
 * persisted. Event payloads stay in the OS calendar store and are never
 * written here (and therefore never enter Beacon JSON backups).
 */

import { loadOnDeviceData, loadOnDeviceSync, saveOnDeviceData } from '../../on-device/store';

export const DEVICE_CALENDAR_SETTINGS_KEY = 'beacon-device-calendar-settings';

export interface DeviceCalendarSettings {
  /** User opted in from Settings. Permissions are requested only after this. */
  enabled: boolean;
  /** Native calendar ids the user chose to show. Empty means none yet. */
  selectedIds: string[];
  /** Optional Beacon color overrides keyed by native calendar id. */
  colorOverrides: Record<string, string>;
}

export const DEFAULT_DEVICE_CALENDAR_SETTINGS: DeviceCalendarSettings = {
  enabled: false,
  selectedIds: [],
  colorOverrides: {},
};

function normalize(value: unknown): DeviceCalendarSettings {
  if (!value || typeof value !== 'object') return { ...DEFAULT_DEVICE_CALENDAR_SETTINGS };
  const raw = value as Partial<DeviceCalendarSettings>;
  const selectedIds = Array.isArray(raw.selectedIds)
    ? raw.selectedIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const colorOverrides: Record<string, string> = {};
  if (raw.colorOverrides && typeof raw.colorOverrides === 'object') {
    for (const [key, color] of Object.entries(raw.colorOverrides)) {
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

export function loadDeviceCalendarSettingsSync(): DeviceCalendarSettings {
  return normalize(loadOnDeviceSync<unknown>(DEVICE_CALENDAR_SETTINGS_KEY, null));
}

export async function loadDeviceCalendarSettings(): Promise<DeviceCalendarSettings> {
  return normalize(await loadOnDeviceData<unknown>(DEVICE_CALENDAR_SETTINGS_KEY, null));
}

export async function saveDeviceCalendarSettings(next: DeviceCalendarSettings): Promise<void> {
  await saveOnDeviceData(DEVICE_CALENDAR_SETTINGS_KEY, normalize(next));
}

/** Keep only preference fields; never accept event caches from a backup. */
export function sanitizeDeviceCalendarSettingsForImport(value: unknown): DeviceCalendarSettings {
  return normalize(value);
}
