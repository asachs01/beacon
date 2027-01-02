/**
 * Screensaver camera snapshot URLs (#430).
 *
 * Add-on / web installs that talk to a Beacon server load stills from
 * `/beacon-api/ha-camera/<entity>` via fetch (cookie or Authorization Bearer),
 * then display a blob URL. The Beacon session never goes in the image URL.
 * Direct Home Assistant blob fetch is PR C.
 */

import { isOnDeviceMode } from '../on-device/mode';
import { getIngressBasePath, isAddOn } from '../utils/ha-env';
import { isCameraEntityId } from '../display/screen-saver-tiles';

export { isCameraEntityId };

/** Camera screensaver is offered only when Beacon can proxy camera_proxy. */
export function cameraScreensaverAvailable(): boolean {
  try {
    return isAddOn() && !isOnDeviceMode();
  } catch {
    return false;
  }
}

/**
 * Same-origin snapshot path for one camera entity. No session query —
 * auth is the Beacon cookie or Authorization Bearer used by other
 * `/beacon-api` fetches. Returns null when the entity is invalid or this
 * install has no Beacon camera proxy (PR C).
 */
export function haCameraSnapshotUrl(entityId: string, bust: string | number): string | null {
  if (!cameraScreensaverAvailable()) {
    // TODO(PR C): fetch `/api/camera_proxy/<entity>` from Home Assistant as a blob.
    return null;
  }
  if (!isCameraEntityId(entityId)) return null;
  const base = getIngressBasePath();
  return `${base}/beacon-api/ha-camera/${encodeURIComponent(entityId)}?t=${bust}`;
}

/**
 * Fetch one still through Beacon's session-gated proxy. Callers must revoke
 * any previous blob URL after createObjectURL.
 */
export async function fetchHaCameraSnapshot(
  entityId: string,
  bust: string | number = Date.now(),
): Promise<Blob | null> {
  const url = haCameraSnapshotUrl(entityId, bust);
  if (!url) return null;
  const response = await fetch(url, {
    cache: 'no-store',
    credentials: 'same-origin',
  });
  const type = response.headers.get('content-type') || '';
  if (!response.ok || !type.startsWith('image/')) return null;
  return response.blob();
}
