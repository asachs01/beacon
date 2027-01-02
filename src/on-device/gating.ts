import type { HaConnectionStatus } from '../api/ha-status';
import type { HideableTab } from '../display/hidden-tabs';

/**
 * Sidebar tabs that need Home Assistant or a multi-device Beacon server.
 * Hidden while on-device mode is active (music players, HA Assist live elsewhere).
 */
export const ON_DEVICE_HIDDEN_TABS: readonly HideableTab[] = ['music'] as const;

/** Settings sections that are HA-only or multi-device-only. */
export const ON_DEVICE_HIDDEN_SETTINGS: readonly string[] = ['voice', 'devices'] as const;

export function onDeviceHiddenTabs(
  onDevice: boolean,
  existingHidden: readonly string[] = [],
): HideableTab[] {
  if (!onDevice) return [...existingHidden] as HideableTab[];
  const set = new Set<string>([...existingHidden, ...ON_DEVICE_HIDDEN_TABS]);
  return [...set] as HideableTab[];
}

export function isOnDeviceSettingsSectionHidden(onDevice: boolean, section: string): boolean {
  return onDevice && ON_DEVICE_HIDDEN_SETTINGS.includes(section);
}

/**
 * Whether Assist / Intercom / Music should mount.
 * Demo mode matches main: those HA-backed surfaces stay on. Only on-device
 * standalone mode hides them.
 */
export function showHaSurfaces(onDevice: boolean, _demoMode = false): boolean {
  return !onDevice;
}

/**
 * Header "Connecting" indicator and the unpaired connection badge.
 * Main hides both in demo (`!demoMode`). On-device mode also hides them.
 */
export function showConnectionBanners(onDevice: boolean, demoMode: boolean): boolean {
  return !onDevice && !demoMode;
}

/**
 * Calendar (and other) header "Connecting..." badge.
 * When Home Assistant is not configured, `connected` stays false on purpose so
 * HA fetches stay off — that must not look like an endless connect attempt (#428).
 */
export function showConnectingIndicator(
  connected: boolean,
  connectionBanners: boolean,
  haStatus: HaConnectionStatus,
): boolean {
  if (connected || !connectionBanners) return false;
  if (haStatus === 'not_configured') return false;
  return true;
}
