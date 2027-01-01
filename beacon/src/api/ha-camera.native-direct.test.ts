/**
 * Native Capacitor path for direct-HA camera snapshots (#430 PR C).
 *
 * CapacitorHttp bypasses WebView CORS so families do not need to add
 * `https://localhost` / `beacon://localhost` to HA cors_allowed_origins for
 * camera stills. Camera mode stays hidden on native direct-HA until a real
 * emulator/device proof lands (this environment has no /dev/kvm). Native
 * shells paired to a Beacon server still use `/beacon-api/ha-camera`.
 *
 * iOS: unverified in this change (no simulator run).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { patchConfig, resetRuntimeConfigCache } from '../config';
import { isNative } from '../native';

const cap = vi.hoisted(() => ({
  native: true,
  get: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => cap.native },
  CapacitorHttp: { get: (...args: unknown[]) => cap.get(...args) },
}));

import {
  cameraScreensaverAvailable,
  directHaCameraProxyRequest,
  fetchHaCameraSnapshot,
  haCameraSnapshotUrl,
} from './ha-camera';

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

describe('native direct-HA camera snapshot path (#430)', () => {
  beforeEach(() => {
    resetRuntimeConfigCache();
    delete window.__BEACON_CONFIG__;
    cap.native = true;
    cap.get.mockReset();
  });

  afterEach(() => {
    resetRuntimeConfigCache();
    delete window.__BEACON_CONFIG__;
    vi.restoreAllMocks();
  });

  it('hides camera mode on native Capacitor in direct-HA mode', () => {
    expect(isNative()).toBe(true);
    patchConfig({ ha_url: 'http://192.168.1.10:8123', ha_token: 'llat-native' });
    expect(cameraScreensaverAvailable()).toBe(false);
    expect(haCameraSnapshotUrl('camera.porch', 7)).toBeNull();
  });

  it('still offers camera when the native shell is paired to a Beacon server', () => {
    window.__BEACON_CONFIG__ = { family_name: 'Native Add-on' };
    expect(cameraScreensaverAvailable()).toBe(true);
    expect(haCameraSnapshotUrl('camera.porch', 7)).toContain('/beacon-api/ha-camera/camera.porch');
  });

  it('builds Bearer CapacitorHttp requests through directHaCameraProxyRequest without a token in the URL', async () => {
    expect(isNative()).toBe(true);
    patchConfig({ ha_url: 'http://192.168.1.10:8123', ha_token: 'llat-native' });

    const planned = directHaCameraProxyRequest('camera.porch', 7);
    expect(planned).not.toBeNull();
    expect(planned!.url).toBe('http://192.168.1.10:8123/api/camera_proxy/camera.porch?t=7');
    expect(planned!.url).not.toMatch(/llat-native|token|Bearer/i);
    expect(planned!.headers.Authorization).toBe('Bearer llat-native');

    const fetchImpl = vi.fn();
    cap.get.mockResolvedValue({
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
      data: btoa(String.fromCharCode(...JPEG_BYTES)),
      url: planned!.url,
    });

    const blob = await fetchHaCameraSnapshot('camera.porch', 7, fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(cap.get).toHaveBeenCalledWith({
      url: planned!.url,
      headers: { Authorization: 'Bearer llat-native' },
      responseType: 'blob',
    });
    expect(blob?.type).toBe('image/jpeg');
  });
});
