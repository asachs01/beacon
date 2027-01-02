/**
 * Shared-screen personal focus (#422): temporary FocusView opened from the
 * family dashboard without locking the device the way Kid Display does.
 */

export function normalizePersonalFocusIdleMinutes(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 2;
  return Math.min(30, Math.round(n));
}

/** Ignore mouse events that the browser synthesizes from a touch. */
export const PERSONAL_FOCUS_TOUCH_MOUSE_MS = 1500;

export function isTouchDerivedMouseEvent(
  event: { type?: string; sourceCapabilities?: { firesTouchEvents?: boolean } | null },
  lastTouchAt: number,
  now = Date.now(),
): boolean {
  if (event.type !== 'mousemove') return false;
  if (event.sourceCapabilities?.firesTouchEvents) return true;
  return lastTouchAt > 0 && now - lastTouchAt < PERSONAL_FOCUS_TOUCH_MOUSE_MS;
}

export type PersonalFocusOpenPlan =
  | { type: 'open-session'; memberId: string }
  /** Device already has a PIN-gated Kid Display lock; ask before skipping it. */
  | { type: 'require-lock-pin'; memberId: string; lockedMemberId: string }
  /** Device lock exists without a family PIN; restore locked Kid Display instead. */
  | { type: 'restore-lock'; lockedMemberId: string }
  | { type: 'noop' };

/**
 * Decide what tapping a member on the shared dashboard should do.
 *
 * Opening personal focus does not ask for a PIN on its own. An existing
 * device Kid Display lock still wins: with a family PIN configured, the
 * open path must prompt for that PIN so a session cannot skip the lock.
 */
export function planPersonalFocusOpen(input: {
  memberId: string;
  personalFocusEnabled: boolean;
  guestActive: boolean;
  lockedFocusMemberId: string | null;
  familyPinConfigured: boolean;
}): PersonalFocusOpenPlan {
  if (!input.personalFocusEnabled || input.guestActive) return { type: 'noop' };
  const locked = input.lockedFocusMemberId;
  if (locked) {
    if (input.familyPinConfigured) {
      return {
        type: 'require-lock-pin',
        memberId: input.memberId,
        lockedMemberId: locked,
      };
    }
    return { type: 'restore-lock', lockedMemberId: locked };
  }
  return { type: 'open-session', memberId: input.memberId };
}
