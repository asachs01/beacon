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
 * Whether HA connection banners / Assist / Intercom / pairing UI should show.
 * Demo mode stays identical to a normal paired session (App Review). Only
 * on-device standalone mode hides HA-only surfaces.
 */
export function showHaSurfaces(onDevice: boolean, _demoMode = false): boolean {
  return !onDevice;
}
