/**
 * Milliseconds until the next local midnight.
 *
 * Built from the local calendar date (`new Date(y, m, d + 1)`), not from
 * adding 24 hours. A US spring-forward day is 23 hours and a fall-back day
 * is 25, so a flat day would fire an hour late or thirty minutes early.
 * Midnight itself is never inside the skipped or repeated hour.
 *
 * A zero or nonsense delay (clock skew) returns a short retry so the caller
 * re-reads the clock instead of spinning or sleeping for days.
 */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  const delay = next.getTime() - now.getTime();
  // 26h covers a 25-hour fall-back day with a little room. Anything outside
  // that is not a real "next local midnight" and should be retried.
  if (delay > 0 && delay <= 26 * 60 * 60 * 1000) return delay;
  return 1000;
}

/**
 * Re-read the clock when the page is shown again after sleep or a hidden tab.
 * A kiosk can stay `visibilityState === "visible"` across OS sleep, so focus
 * and pageshow are watched too. The handler always runs; callers decide
 * whether the local day actually changed.
 */
export function bindPageWake(onWake: () => void): () => void {
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('focus', onWake);
  window.addEventListener('pageshow', onWake);
  return () => {
    document.removeEventListener('visibilitychange', onWake);
    window.removeEventListener('focus', onWake);
    window.removeEventListener('pageshow', onWake);
  };
}
