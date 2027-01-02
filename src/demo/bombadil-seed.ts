import type { BeaconSettings } from '../hooks/useSettings';
import type { FamilyMember } from '../types/family';

/**
 * Demo URL flag for nightly Bombadil runs (`?bombadil=1`).
 *
 * Seeds a family PIN lock (hasPin only — no plaintext digits for the fuzzer),
 * short screensaver idle, edit-dashboard PIN gate, and kiosk mode so the
 * screensaver / corner-gesture contract from #432 is in play.
 */
export const BOMBADIL_QUERY_FLAG = 'bombadil';

/**
 * Idle minutes used by Bombadil.
 *
 * The product default is minutes; nightly docs still describe a ~1 minute
 * kiosk idle. Under Bombadil, CDP state capture tends to wake longer timers,
 * so the seed uses 3 seconds so a single `nudgeIdle` gap can satisfy
 * "configured idle → screensaver". Keep this in sync with
 * `bombadil/FALSE_ALARMS.md`.
 */
export const BOMBADIL_SCREENSAVER_IDLE_MINUTES = 3 / 60;

export function demoBombadilRequested(): boolean {
  if (import.meta.env.VITE_DEMO !== 'true') return false;
  if (typeof window === 'undefined') return false;
  const raw = new URLSearchParams(window.location.search).get(BOMBADIL_QUERY_FLAG);
  return raw === '1' || raw === 'true' || raw === '';
}

/**
 * Apply Bombadil-only overrides on top of the Rivera demo fixtures.
 * Does not write a plaintext PIN — only `hasPin: true` so lock UI engages
 * while the specification never learns digits the fuzzer could type.
 */
export function applyBombadilDemoSeed(
  settings: Partial<BeaconSettings>,
  members: FamilyMember[],
): { settings: Partial<BeaconSettings>; members: FamilyMember[] } {
  if (!demoBombadilRequested()) {
    return { settings, members };
  }

  const nextSettings: Partial<BeaconSettings> = {
    ...settings,
    screenSaverEnabled: true,
    screenSaverMode: 'clock',
    dimTimeout: BOMBADIL_SCREENSAVER_IDLE_MINUTES,
    screenSaverTimeout: BOMBADIL_SCREENSAVER_IDLE_MINUTES,
    advancedDashboard: true,
    dashboardEditAccess: 'pin',
    kioskMode: true,
    kioskRevealGesture: true,
    // So `.night-dim` can appear and the pointer-events invariant is reachable.
    nightModeEnabled: true,
    nightModeOverride: 'on',
    nightModeBrightness: 40,
    nightModeClockOnly: false,
  };

  const nextMembers = members.map((member) => {
    if (member.id !== 'alex-rivera') return member;
    const { pin: _pin, ...rest } = member;
    return { ...rest, hasPin: true };
  });

  return { settings: nextSettings, members: nextMembers };
}
