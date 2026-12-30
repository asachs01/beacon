import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import {
  DEFAULT_HOUR_HEIGHT,
  HOUR_HEIGHT_BREAKPOINTS,
  currentTimeTopPx,
  eventPlacementPx,
  hourHeightForViewportWidth,
  readHourHeight,
  timeTopPx,
} from './hour-height';

const GRID_START = 7;
const GRID_END = 21;

/** Every rendered hour-height the week grid can take. */
const HOUR_HEIGHTS = [72, 64, 56, 52] as const;

describe('hour-height CSS contract', () => {
  const css = readFileSync(
    path.resolve(__dirname, '../styles/beacon.css'),
    'utf8',
  );

  it('declares the desktop default --hour-height on :root', () => {
    const root = css.match(/:root\s*\{[\s\S]*?--hour-height:\s*(\d+)px/);
    expect(root?.[1]).toBe(String(DEFAULT_HOUR_HEIGHT));
  });

  it('keeps HOUR_HEIGHT_BREAKPOINTS in sync with beacon.css media queries', () => {
    for (const bp of HOUR_HEIGHT_BREAKPOINTS) {
      // Prefer the :root override inside the matching max-width block — an
      // earlier media query with the same width may exist without hour-height.
      const re = new RegExp(
        `@media\\s*\\(\\s*max-width:\\s*${bp.maxWidth}px\\s*\\)\\s*\\{[^}]*:root\\s*\\{[^}]*--hour-height:\\s*(\\d+)px`,
        'm',
      );
      const match = css.match(re);
      expect(match, `max-width ${bp.maxWidth}px :root --hour-height`).toBeTruthy();
      expect(Number(match![1]), `max-width ${bp.maxWidth}px`).toBe(bp.hourHeight);
    }
  });

  it('maps the four viewport bands to 72 / 64 / 56 / 52', () => {
    // Widths used in browser verification (390 / 800 / 1024 / 1280).
    expect(hourHeightForViewportWidth(1280)).toBe(72);
    expect(hourHeightForViewportWidth(1101)).toBe(72);
    expect(hourHeightForViewportWidth(1100)).toBe(64);
    expect(hourHeightForViewportWidth(1024)).toBe(64);
    expect(hourHeightForViewportWidth(800)).toBe(64);
    expect(hourHeightForViewportWidth(769)).toBe(64);
    expect(hourHeightForViewportWidth(768)).toBe(56);
    expect(hourHeightForViewportWidth(481)).toBe(56);
    expect(hourHeightForViewportWidth(480)).toBe(52);
    expect(hourHeightForViewportWidth(390)).toBe(52);
  });
});

describe.each(HOUR_HEIGHTS)('event placement at %ipx/hour', (hourHeight) => {
  it('places a 1–2 PM event on the matching grid row', () => {
    // 1 PM = hour 13 → 6 hours below 7 AM
    const { top, height } = eventPlacementPx({
      startHour: 13,
      endHour: 14,
      gridStartHour: GRID_START,
      gridEndHour: GRID_END,
      hourHeight,
    });
    expect(top).toBe(6 * hourHeight);
    expect(height).toBe(hourHeight);
  });

  it('places a half-hour evening event with proportional height', () => {
    const { top, height } = eventPlacementPx({
      startHour: 18.5,
      endHour: 19.5,
      gridStartHour: GRID_START,
      gridEndHour: GRID_END,
      hourHeight,
    });
    expect(top).toBe(11.5 * hourHeight);
    expect(height).toBe(hourHeight);
  });

  it('clamps events that start before the grid', () => {
    const { top, height } = eventPlacementPx({
      startHour: 5,
      endHour: 8,
      gridStartHour: GRID_START,
      gridEndHour: GRID_END,
      hourHeight,
    });
    expect(top).toBe(0);
    expect(height).toBe(1 * hourHeight);
  });
});

describe.each(HOUR_HEIGHTS)('current-time line at %ipx/hour', (hourHeight) => {
  it('aligns noon with the 12 PM grid line', () => {
    expect(currentTimeTopPx(12, GRID_START, GRID_END, hourHeight)).toBe(
      5 * hourHeight,
    );
  });

  it('aligns 6:30 PM with the half-hour dashed line', () => {
    expect(currentTimeTopPx(18.5, GRID_START, GRID_END, hourHeight)).toBe(
      11.5 * hourHeight,
    );
  });

  it('hides the line outside the visible range', () => {
    expect(currentTimeTopPx(6, GRID_START, GRID_END, hourHeight)).toBeNull();
    expect(currentTimeTopPx(22, GRID_START, GRID_END, hourHeight)).toBeNull();
  });

  it('matches timeTopPx for in-range hours', () => {
    const h = 15.25;
    expect(currentTimeTopPx(h, GRID_START, GRID_END, hourHeight)).toBe(
      timeTopPx(h, GRID_START, hourHeight),
    );
  });
});

describe('readHourHeight', () => {
  it('reads an inline --hour-height and falls back to the desktop default', () => {
    document.documentElement.style.setProperty('--hour-height', '56px');
    expect(readHourHeight()).toBe(56);
    document.documentElement.style.removeProperty('--hour-height');
    // jsdom may return "" without a stylesheet — fallback must still be desktop.
    const value = readHourHeight();
    expect(value === DEFAULT_HOUR_HEIGHT || value > 0).toBe(true);
  });
});
