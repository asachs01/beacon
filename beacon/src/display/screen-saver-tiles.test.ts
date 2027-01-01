import { describe, expect, it } from 'vitest';
import { normalizeScreenSaverMode, screenSaverModeShowsCamera } from './screen-saver-mode';
import {
  SCREEN_SAVER_TILE_CAP,
  normalizeScreenSaverCameraEntity,
  normalizeScreenSaverTiles,
} from './screen-saver-tiles';

describe('screensaver camera and tiles (#430)', () => {
  it('keeps camera modes and maps unknown values to clock', () => {
    expect(normalizeScreenSaverMode('camera')).toBe('camera');
    expect(normalizeScreenSaverMode('camera_clock')).toBe('camera_clock');
    expect(normalizeScreenSaverMode('slideshow')).toBe('clock');
    expect(screenSaverModeShowsCamera('camera')).toBe(true);
    expect(screenSaverModeShowsCamera('photos')).toBe(false);
  });

  it('caps tiles at three unique entity ids', () => {
    expect(SCREEN_SAVER_TILE_CAP).toBe(3);
    expect(normalizeScreenSaverTiles([
      'sensor.one',
      'sensor.one',
      'light.kitchen',
      'not-an-entity',
      'binary_sensor.door',
      'sensor.four',
    ])).toEqual(['sensor.one', 'light.kitchen', 'binary_sensor.door']);
    expect(normalizeScreenSaverCameraEntity('camera.porch')).toBe('camera.porch');
    expect(normalizeScreenSaverCameraEntity('light.kitchen')).toBe('');
  });
});
