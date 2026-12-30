/**
 * Direct calendar preferences (no secrets, no event payloads).
 */

import { loadOnDeviceData, loadOnDeviceSync, saveOnDeviceData } from '../../on-device/store';
import type { DirectProvider } from './ids';

export const DIRECT_CALENDAR_SETTINGS_KEY = 'beacon-direct-calendar-settings';

export interface DirectProviderSettings {
  connected: boolean;
  accountLabel: string;
  selectedIds: string[];
  colorOverrides: Record<string, string>;
  /** User dismissed the duplicate warning for this provider. */
  hideDuplicateWarning: boolean;
}

export interface DirectCalendarSettings {
  icloud: DirectProviderSettings;
  google: DirectProviderSettings;
  microsoft: DirectProviderSettings;
}

const EMPTY: DirectProviderSettings = {
  connected: false,
  accountLabel: '',
  selectedIds: [],
  colorOverrides: {},
  hideDuplicateWarning: false,
};

export const DEFAULT_DIRECT_CALENDAR_SETTINGS: DirectCalendarSettings = {
  icloud: { ...EMPTY },
  google: { ...EMPTY },
  microsoft: { ...EMPTY },
};

function normalizeProvider(value: unknown): DirectProviderSettings {
  if (!value || typeof value !== 'object') return { ...EMPTY };
  const raw = value as Partial<DirectProviderSettings>;
  const selectedIds = Array.isArray(raw.selectedIds)
    ? raw.selectedIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const colorOverrides: Record<string, string> = {};
  if (raw.colorOverrides && typeof raw.colorOverrides === 'object') {
    for (const [k, color] of Object.entries(raw.colorOverrides)) {
      if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) colorOverrides[k] = color;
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

export function normalizeDirectCalendarSettings(value: unknown): DirectCalendarSettings {
  if (!value || typeof value !== 'object') {
    return {
      icloud: { ...EMPTY },
      google: { ...EMPTY },
      microsoft: { ...EMPTY },
    };
  }
  const raw = value as Partial<DirectCalendarSettings>;
  return {
    icloud: normalizeProvider(raw.icloud),
    google: normalizeProvider(raw.google),
    microsoft: normalizeProvider(raw.microsoft),
  };
}

export function loadDirectCalendarSettingsSync(): DirectCalendarSettings {
  return normalizeDirectCalendarSettings(loadOnDeviceSync(DIRECT_CALENDAR_SETTINGS_KEY, null));
}

export async function loadDirectCalendarSettings(): Promise<DirectCalendarSettings> {
  return normalizeDirectCalendarSettings(await loadOnDeviceData(DIRECT_CALENDAR_SETTINGS_KEY, null));
}

export async function saveDirectCalendarSettings(next: DirectCalendarSettings): Promise<void> {
  await saveOnDeviceData(DIRECT_CALENDAR_SETTINGS_KEY, normalizeDirectCalendarSettings(next));
}

export function sanitizeDirectCalendarSettingsForImport(value: unknown): DirectCalendarSettings {
  return normalizeDirectCalendarSettings(value);
}

export function providerSettings(
  settings: DirectCalendarSettings,
  provider: DirectProvider,
): DirectProviderSettings {
  return settings[provider];
}
