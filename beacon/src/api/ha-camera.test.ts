import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cameraScreensaverAvailable,
  fetchHaCameraSnapshot,
  haCameraSnapshotUrl,
  isCameraEntityId,
} from './ha-camera';
import { setDeviceSessionToken } from './device-session';

describe('ha camera client URLs (#430)', () => {
  afterEach(() => {
    delete window.__BEACON_CONFIG__;
    localStorage.clear();
    setDeviceSessionToken(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('validates camera entity ids', () => {
    expect(isCameraEntityId('camera.front_door')).toBe(true);
    expect(isCameraEntityId('light.kitchen')).toBe(false);
  });

  it('hides camera snapshots when there is no Beacon server', () => {
    expect(cameraScreensaverAvailable()).toBe(false);
    expect(haCameraSnapshotUrl('camera.front_door', 1)).toBeNull();
  });

  it('builds a Beacon proxy URL without putting the session in the query', () => {
    window.__BEACON_CONFIG__ = { family_name: 'Test' };
    setDeviceSessionToken('secret-session-token');
    expect(cameraScreensaverAvailable()).toBe(true);
    const url = haCameraSnapshotUrl('camera.front_door', 42);
    expect(url).toBe('/beacon-api/ha-camera/camera.front_door?t=42');
    expect(url).not.toContain('session=');
    expect(url).not.toContain('secret-session-token');
  });

  it('fetches the snapshot with same-origin credentials and returns a blob', async () => {
    window.__BEACON_CONFIG__ = { family_name: 'Test' };
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null) },
      blob: async () => jpeg,
    }));
    vi.stubGlobal('fetch', fetchMock);

    const blob = await fetchHaCameraSnapshot('camera.front_door', 7);
    expect(blob).toBe(jpeg);
    expect(fetchMock).toHaveBeenCalledWith(
      '/beacon-api/ha-camera/camera.front_door?t=7',
      expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }),
    );
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('session=');
  });
});
