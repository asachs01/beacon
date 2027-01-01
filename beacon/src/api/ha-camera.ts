/**
 * Screensaver camera snapshots (#430).
 *
 * - Beacon server (add-on / Docker / native shell paired to Beacon):
 *   same-origin `/beacon-api/ha-camera/<entity>` via cookie or Authorization
 *   Bearer, then a blob URL. No session query on the image URL.
 * - Direct Home Assistant (browser): `GET /api/camera_proxy/<entity>` with
 *   `Authorization: Bearer` via `window.fetch`, then a blob URL.
 * - Direct Home Assistant on Capacitor native: the request is built the same
 *   way, but camera mode stays hidden until a real device/emulator proof
 *   lands. The fetch path uses CapacitorHttp (no WebView CORS) when called.
 *
 * Never put the long-lived token in an `<img src>`.
 */

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { getConfig } from '../config';
import { isOnDeviceMode } from '../on-device/mode';
import { getIngressBasePath, isAddOn } from '../utils/ha-env';
import { isCameraEntityId } from '../display/screen-saver-tiles';

export { isCameraEntityId };

function directHaBaseUrl(): string | null {
  const config = getConfig();
  if (config.ha_url && !config.ha_url.includes('supervisor')) {
    return config.ha_url.replace(/\/$/, '');
  }
  return null;
}

function directHaToken(): string {
  return String(getConfig().ha_token || '');
}

/**
 * True when this shell can offer camera screensaver modes.
 * On-device mode: never. Beacon server: yes. Direct HA in a browser: yes.
 * Direct HA inside Capacitor: hidden until native proof ships (Lightkeeper).
 */
export function cameraScreensaverAvailable(): boolean {
  try {
    if (isOnDeviceMode()) return false;
    if (isAddOn()) return true;
    if (!directHaBaseUrl() || !directHaToken()) return false;
    // Native direct-HA camera stays off until an emulator/device proof exists.
    if (Capacitor.isNativePlatform()) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Same-origin Beacon proxy URL (add-on path only). Direct mode returns null —
 * callers must use {@link fetchHaCameraSnapshot} so the Bearer token never
 * lands in an `<img src>`.
 */
export function haCameraSnapshotUrl(entityId: string, bust: string | number): string | null {
  if (!isCameraEntityId(entityId)) return null;
  if (!isAddOn() || isOnDeviceMode()) return null;
  const base = getIngressBasePath();
  return `${base}/beacon-api/ha-camera/${encodeURIComponent(entityId)}?t=${bust}`;
}

/**
 * Build the direct-HA camera_proxy request. Exported so tests lock the same
 * shape {@link fetchHaCameraSnapshot} uses. Never use the URL as `<img src>`.
 */
export function directHaCameraProxyRequest(entityId: string, bust: string | number = 1): {
  url: string;
  headers: Record<string, string>;
} | null {
  if (isOnDeviceMode() || isAddOn() || !isCameraEntityId(entityId)) return null;
  const base = directHaBaseUrl();
  const token = directHaToken();
  if (!base || !token) return null;
  return {
    url: `${base}/api/camera_proxy/${encodeURIComponent(entityId)}?t=${encodeURIComponent(String(bust))}`,
    headers: { Authorization: `Bearer ${token}` },
  };
}

/**
 * Fetch one camera still as a Blob. Add-on uses the Beacon proxy; direct HA
 * uses Bearer auth (CapacitorHttp on native, window.fetch on web). Returns
 * null when unavailable or the response is not an image.
 */
export async function fetchHaCameraSnapshot(
  entityId: string,
  bust: string | number = Date.now(),
  fetchImpl: typeof fetch = fetch,
): Promise<Blob | null> {
  if (!isCameraEntityId(entityId) || isOnDeviceMode()) return null;

  if (isAddOn()) {
    const url = haCameraSnapshotUrl(entityId, bust);
    if (!url) return null;
    const response = await fetchImpl(url, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    return imageBlobOrNull(response);
  }

  const planned = directHaCameraProxyRequest(entityId, bust);
  if (!planned) return null;

  if (Capacitor.isNativePlatform()) {
    return fetchDirectViaCapacitorHttp(planned);
  }

  const response = await fetchImpl(planned.url, {
    cache: 'no-store',
    headers: planned.headers,
  });
  return imageBlobOrNull(response);
}

async function fetchDirectViaCapacitorHttp(planned: {
  url: string;
  headers: Record<string, string>;
}): Promise<Blob | null> {
  // CapacitorHttp uses the platform HTTP stack and bypasses WebView CORS.
  // Do not enable plugins.CapacitorHttp (that would patch window.fetch app-wide).
  const res = await CapacitorHttp.get({
    url: planned.url,
    headers: planned.headers,
    responseType: 'blob',
  });
  if (res.status < 200 || res.status >= 300) return null;
  const type = contentTypeFromHeaders(res.headers);
  if (!type.startsWith('image/')) return null;
  return capacitorBodyToBlob(res.data, type);
}

function contentTypeFromHeaders(headers: Record<string, string> | undefined): string {
  if (!headers) return '';
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === 'content-type') return String(value || '');
  }
  return '';
}

/** Native CapacitorHttp often returns binary as a base64 string. */
export function capacitorBodyToBlob(data: unknown, contentType: string): Blob | null {
  if (data instanceof Blob) return data.type ? data : new Blob([data], { type: contentType });
  if (data instanceof ArrayBuffer) return new Blob([data], { type: contentType });
  if (typeof data === 'string') {
    try {
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: contentType });
    } catch {
      return null;
    }
  }
  return null;
}

async function imageBlobOrNull(response: Response): Promise<Blob | null> {
  const type = response.headers.get('content-type') || '';
  if (!response.ok || !type.startsWith('image/')) return null;
  return response.blob();
}
