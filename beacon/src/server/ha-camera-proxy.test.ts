import { describe, expect, it } from 'vitest';
import { haCameraEntityFromUrl, isCameraEntityId } from '../../lib/ha-camera-proxy.cjs';

describe('ha camera proxy path guards (#430)', () => {
  it('accepts a camera entity and optional cache-bust query only', () => {
    expect(isCameraEntityId('camera.front_door')).toBe(true);
    expect(haCameraEntityFromUrl('/beacon-api/ha-camera/camera.front_door')).toBe('camera.front_door');
    expect(haCameraEntityFromUrl('/beacon-api/ha-camera/camera.front_door?t=123')).toBe('camera.front_door');
  });

  it('rejects a session query so the token cannot ride on image URLs', () => {
    expect(haCameraEntityFromUrl('/beacon-api/ha-camera/camera.front_door?session=abc')).toBeNull();
    expect(haCameraEntityFromUrl('/beacon-api/ha-camera/camera.front_door?t=123&session=abc')).toBeNull();
  });

  it('rejects non-camera domains, traversal, and extra path segments', () => {
    expect(isCameraEntityId('light.kitchen')).toBe(false);
    expect(haCameraEntityFromUrl('/beacon-api/ha-camera/light.kitchen')).toBeNull();
    expect(haCameraEntityFromUrl('/beacon-api/ha-camera/camera.front/../secret')).toBeNull();
    expect(haCameraEntityFromUrl('/beacon-api/ha-camera/camera.front_door/extra')).toBeNull();
    expect(haCameraEntityFromUrl('/beacon-api/ha-camera/%2e%2e/camera.front_door')).toBeNull();
    expect(haCameraEntityFromUrl('/beacon-api/ha-camera/camera.front_door?t=1&redirect=1')).toBeNull();
    expect(haCameraEntityFromUrl('/beacon-api/ha-media/camera.front_door')).toBeNull();
  });
});
