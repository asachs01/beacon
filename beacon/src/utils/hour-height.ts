/**
 * Week-grid vertical scale.
 *
 * CSS owns the rendered row height via `--hour-height` on `:root`
 * (see `src/styles/beacon.css`). JS must read that value at runtime so
 * event tops, heights, the current-time line, and initial scroll stay
 * aligned after breakpoint changes and window resizes.
 */

/** Fallback when `--hour-height` is unavailable (matches `:root` in beacon.css). */
export const DEFAULT_HOUR_HEIGHT = 72;

/**
 * Viewport breakpoints that change `--hour-height` in beacon.css.
 * Ordered narrowest-first. Keep in sync with the `@media` rules there;
 * `hour-height.test.ts` guards the pairing.
 */
export const HOUR_HEIGHT_BREAKPOINTS = [
  { maxWidth: 480, hourHeight: 52 },
  { maxWidth: 768, hourHeight: 56 },
  { maxWidth: 1100, hourHeight: 64 },
] as const;

/** Resolve the CSS hour height for a viewport width (for tests / SSR). */
export function hourHeightForViewportWidth(width: number): number {
  for (const bp of HOUR_HEIGHT_BREAKPOINTS) {
    if (width <= bp.maxWidth) return bp.hourHeight;
  }
  return DEFAULT_HOUR_HEIGHT;
}

/** Read live `--hour-height` from an element (defaults to `:root`). */
export function readHourHeight(
  el: Element | null | undefined =
    typeof document !== 'undefined' ? document.documentElement : null,
): number {
  if (!el || typeof getComputedStyle === 'undefined') return DEFAULT_HOUR_HEIGHT;
  const raw = getComputedStyle(el).getPropertyValue('--hour-height').trim();
  const px = parseFloat(raw);
  return Number.isFinite(px) && px > 0 ? px : DEFAULT_HOUR_HEIGHT;
}

/** Pixel offset from the top of the timed grid for a fractional hour-of-day. */
export function timeTopPx(
  absoluteHour: number,
  gridStartHour: number,
  hourHeight: number,
): number {
  return (absoluteHour - gridStartHour) * hourHeight;
}

export interface EventPlacement {
  top: number;
  height: number;
}

/** Top/height for a timed event clamped to the visible hour range. */
export function eventPlacementPx(opts: {
  startHour: number;
  endHour: number;
  gridStartHour: number;
  gridEndHour: number;
  hourHeight: number;
  minHeight?: number;
}): EventPlacement {
  const clampedStart = Math.max(opts.startHour, opts.gridStartHour);
  const clampedEnd = Math.min(opts.endHour, opts.gridEndHour);
  const top = timeTopPx(clampedStart, opts.gridStartHour, opts.hourHeight);
  const height = Math.max(
    (clampedEnd - clampedStart) * opts.hourHeight,
    opts.minHeight ?? 22,
  );
  return { top, height };
}

/** Current-time indicator top, or null when outside the visible range. */
export function currentTimeTopPx(
  absoluteHour: number,
  gridStartHour: number,
  gridEndHour: number,
  hourHeight: number,
): number | null {
  if (absoluteHour < gridStartHour || absoluteHour > gridEndHour) return null;
  return timeTopPx(absoluteHour, gridStartHour, hourHeight);
}
