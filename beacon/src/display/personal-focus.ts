/**
 * Shared-screen personal focus (#422): temporary FocusView opened from the
 * family dashboard without locking the device the way Kid Display does.
 */

export function normalizePersonalFocusIdleMinutes(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 2;
  return Math.min(60, Math.round(n));
}
