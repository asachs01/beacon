/**
 * Kid Display (focus mode) resolution.
 *
 * A display is locked to one family member either by URL param
 * (?display=<memberId>, wins — survives kiosk-browser reboots) or by a
 * device-local localStorage key.
 *
 * Deliberately NOT part of BeaconSettings: settings sync across devices
 * via beacon-store, and the display assignment must stay per-device.
 *
 * The native shell also copies the id into Capacitor Preferences. The
 * bundled UI and the server UI are different origins, so localStorage does
 * not follow a navigation between them. The shell reads the preference when
 * it builds the server URL, which is how ?display= survives an app restart.
 */

import { Capacitor } from '@capacitor/core';
import { removeSecureItem, setSecureItem, getSecureItem } from './api/secure-storage';

const FOCUS_STORAGE_KEY = 'beacon_display_member';
const FOCUS_URL_PARAM = 'display';

function nativeShell(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function readLocalFocus(): string | null {
  try {
    return localStorage.getItem(FOCUS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeLocalFocus(id: string | null): void {
  try {
    if (id) localStorage.setItem(FOCUS_STORAGE_KEY, id);
    else localStorage.removeItem(FOCUS_STORAGE_KEY);
  } catch {
    /* localStorage unavailable */
  }
}

export function getFocusMemberId(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get(FOCUS_URL_PARAM);
  if (fromUrl) return fromUrl;
  return readLocalFocus();
}

export function setDeviceFocusMember(id: string | null): void {
  writeLocalFocus(id);
  if (!nativeShell()) return;
  if (id) void setSecureItem(FOCUS_STORAGE_KEY, id);
  else void removeSecureItem(FOCUS_STORAGE_KEY);
}

/**
 * Copy the display id between the URL, localStorage, and native preferences
 * before the first paint. Call this from the shell startup, on either origin.
 */
export async function hydrateFocusMember(): Promise<void> {
  if (!nativeShell()) return;
  const fromUrl = new URLSearchParams(window.location.search).get(FOCUS_URL_PARAM);
  if (fromUrl) {
    writeLocalFocus(fromUrl);
    await setSecureItem(FOCUS_STORAGE_KEY, fromUrl);
    return;
  }
  const stored = await getSecureItem(FOCUS_STORAGE_KEY);
  if (stored) {
    writeLocalFocus(stored);
    return;
  }
  const local = readLocalFocus();
  if (local) await setSecureItem(FOCUS_STORAGE_KEY, local);
}

export function clearFocusMode(): void {
  setDeviceFocusMember(null);
  const url = new URL(window.location.href);
  if (url.searchParams.has(FOCUS_URL_PARAM)) {
    url.searchParams.delete(FOCUS_URL_PARAM);
    window.history.replaceState({}, '', url);
  }
}

export function buildFocusUrl(memberId: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set(FOCUS_URL_PARAM, memberId);
  return url.toString();
}
