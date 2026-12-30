/**
 * Direct calendar preferences (no secrets, no event payloads, no account labels).
 * Account emails/labels live in the credential vault. This whole key is excluded
 * from Beacon JSON backups because selected calendar IDs can embed emails or
 * account numbers and credentials cannot be restored from a backup anyway.
 */

import { loadOnDeviceData, loadOnDeviceSync, saveOnDeviceData } from '../../on-device/store';
import type { DirectProvider } from './ids';
import { vaultGet, vaultSet, vaultSetAccountLabel } from './vault';

export const DIRECT_CALENDAR_SETTINGS_KEY = 'beacon-direct-calendar-settings';

export interface DirectProviderSettings {
  connected: boolean;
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
  const raw = value as Partial<DirectProviderSettings> & { accountLabel?: unknown };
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

/** Move leftover accountLabel fields from localStorage into the vault once. */
async function migrateAccountLabelsFromLocal(raw: unknown): Promise<boolean> {
  if (!raw || typeof raw !== 'object') return false;
  let changed = false;
  const row = raw as Record<string, unknown>;
  for (const provider of ['icloud', 'google', 'microsoft'] as const) {
    const entry = row[provider];
    if (!entry || typeof entry !== 'object') continue;
    const label = (entry as { accountLabel?: unknown }).accountLabel;
    if (typeof label !== 'string' || !label.trim()) continue;
    if (provider === 'icloud') {
      if (!(await vaultGet('icloud.email'))) {
        await vaultSet('icloud.email', label.trim().slice(0, 200));
      }
    } else {
      const existing = await vaultGet(
        provider === 'google' ? 'google.accountLabel' : 'microsoft.accountLabel',
      );
      if (!existing) await vaultSetAccountLabel(provider, label);
    }
    changed = true;
  }
  return changed;
}

export function loadDirectCalendarSettingsSync(): DirectCalendarSettings {
  return normalizeDirectCalendarSettings(loadOnDeviceSync(DIRECT_CALENDAR_SETTINGS_KEY, null));
}

export async function loadDirectCalendarSettings(): Promise<DirectCalendarSettings> {
  const raw = await loadOnDeviceData(DIRECT_CALENDAR_SETTINGS_KEY, null);
  const migrated = await migrateAccountLabelsFromLocal(raw);
  const normalized = normalizeDirectCalendarSettings(raw);
  if (migrated) {
    await saveOnDeviceData(DIRECT_CALENDAR_SETTINGS_KEY, normalized);
  }
  return normalized;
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
