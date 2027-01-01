import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { patchConfig, resetRuntimeConfigCache } from '../config';
import { setDeviceSessionToken } from './device-session';

const cap = vi.hoisted(() => ({
  native: false,
  get: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => cap.native },
  CapacitorHttp: { get: (...args: unknown[]) => cap.get(...args) },
}));

import {
  cameraScreensaverAvailable,
  capacitorBodyToBlob,
  directHaCameraProxyRequest,
  fetchHaCameraSnapshot,
  haCameraSnapshotUrl,
  isCameraEntityId,
} from './ha-camera';

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const JPEG = new Blob([JPEG_BYTES], { type: 'image/jpeg' });

describe('ha camera client (#430)', () => {
  beforeEach(() => {
    resetRuntimeConfigCache();
    delete window.__BEACON_CONFIG__;
    localStorage.clear();
    setDeviceSessionToken(null);
    cap.native = false;
    cap.get.mockReset();
  });

  afterEach(() => {
    resetRuntimeConfigCache();
    delete window.__BEACON_CONFIG__;
    setDeviceSessionToken(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('validates camera entity ids', () => {
    expect(isCameraEntityId('camera.front_door')).toBe(true);
    expect(isCameraEntityId('light.kitchen')).toBe(false);
  });

  it('hides camera snapshots when there is no Beacon server and no direct HA token', () => {
    expect(cameraScreensaverAvailable()).toBe(false);
    expect(haCameraSnapshotUrl('camera.front_door', 1)).toBeNull();
  });

  it('hides camera mode on native Capacitor in direct-HA mode until proven', () => {
    cap.native = true;
    patchConfig({ ha_url: 'http://ha.local:8123', ha_token: 'secret-token' });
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

  it('fetches the Beacon proxy snapshot with same-origin credentials', async () => {
    window.__BEACON_CONFIG__ = { family_name: 'Test' };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null) },
      blob: async () => JPEG,
    }));
    vi.stubGlobal('fetch', fetchMock);

    const blob = await fetchHaCameraSnapshot('camera.front_door', 7);
    expect(blob).toBe(JPEG);
    expect(fetchMock).toHaveBeenCalledWith(
      '/beacon-api/ha-camera/camera.front_door?t=7',
      expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }),
    );
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('session=');
  });

  it('builds direct HA requests through directHaCameraProxyRequest and keeps the token out of the URL', async () => {
    patchConfig({ ha_url: 'http://ha.local:8123', ha_token: 'secret-token' });
    expect(cameraScreensaverAvailable()).toBe(true);
    expect(haCameraSnapshotUrl('camera.front_door', 1)).toBeNull();

    const req = directHaCameraProxyRequest('camera.front_door', 99);
    expect(req).toEqual({
      url: 'http://ha.local:8123/api/camera_proxy/camera.front_door?t=99',
      headers: { Authorization: 'Bearer secret-token' },
    });
    expect(req?.url).not.toContain('secret-token');

    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(req!.url);
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer secret-token' });
      return {
        ok: true,
        headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null) },
        blob: async () => JPEG,
      } as unknown as Response;
    });

    const blob = await fetchHaCameraSnapshot('camera.front_door', 99, fetchImpl);
    expect(blob).toBe(JPEG);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('uses CapacitorHttp for native direct HA and does not call window.fetch', async () => {
    cap.native = true;
    patchConfig({ ha_url: 'http://ha.local:8123', ha_token: 'secret-token' });
    const planned = directHaCameraProxyRequest('camera.porch', 7);
    expect(planned).not.toBeNull();

    const fetchImpl = vi.fn();
    cap.get.mockResolvedValue({
      status: 200,
      headers: { 'Content-Type': 'image/jpeg' },
      data: btoa(String.fromCharCode(...JPEG_BYTES)),
      url: planned!.url,
    });

    const blob = await fetchHaCameraSnapshot('camera.porch', 7, fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(cap.get).toHaveBeenCalledWith({
      url: planned!.url,
      headers: { Authorization: 'Bearer secret-token' },
      responseType: 'blob',
    });
    expect(blob?.type).toBe('image/jpeg');
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(JPEG_BYTES);
  });

  it('rejects non-image direct HA responses', async () => {
    patchConfig({ ha_url: 'http://ha.local:8123', ha_token: 'secret-token' });
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      blob: async () => new Blob(['{}'], { type: 'application/json' }),
    } as unknown as Response));

    expect(await fetchHaCameraSnapshot('camera.front_door', 1, fetchImpl)).toBeNull();
  });

  it('guards directHaCameraProxyRequest in on-device mode', () => {
    localStorage.setItem('beacon-on-device-mode', '1');
    patchConfig({ ha_url: 'http://ha.local:8123', ha_token: 'secret-token' });
    expect(directHaCameraProxyRequest('camera.front_door', 1)).toBeNull();
  });

  it('decodes CapacitorHttp base64 bodies into image blobs', () => {
    const blob = capacitorBodyToBlob(btoa(String.fromCharCode(...JPEG_BYTES)), 'image/jpeg');
    expect(blob?.type).toBe('image/jpeg');
  });
});
