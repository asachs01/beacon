import { afterEach, describe, expect, it } from 'vitest';
import { cameraScreensaverAvailable, haCameraSnapshotUrl, isCameraEntityId } from './ha-camera';

describe('ha camera client URLs (#430)', () => {
  afterEach(() => {
    delete window.__BEACON_CONFIG__;
    localStorage.clear();
  });

  it('validates camera entity ids', () => {
    expect(isCameraEntityId('camera.front_door')).toBe(true);
    expect(isCameraEntityId('light.kitchen')).toBe(false);
  });

  it('hides camera snapshots when there is no Beacon server', () => {
    expect(cameraScreensaverAvailable()).toBe(false);
    expect(haCameraSnapshotUrl('camera.front_door', 1)).toBeNull();
  });

  it('builds a Beacon proxy URL when the add-on runtime is present', () => {
    window.__BEACON_CONFIG__ = { family_name: 'Test' };
    expect(cameraScreensaverAvailable()).toBe(true);
    expect(haCameraSnapshotUrl('camera.front_door', 42)).toContain('/beacon-api/ha-camera/camera.front_door?t=42');
  });
});
