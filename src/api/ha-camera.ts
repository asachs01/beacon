/**
 * Screensaver camera snapshot URLs (#430).
 *
 * PR B: add-on / web installs that talk to a Beacon server load stills from
 * `/beacon-api/ha-camera/<entity>`. Direct Home Assistant blob fetch is PR C.
 * Until then, callers should hide camera mode when `!isAddOn()`.
 */

import { withDeviceSession } from './device-session';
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
 * Same-origin snapshot URL for one camera entity. Returns null when the
 * entity is invalid or this install has no Beacon camera proxy (PR C).
 */
export function haCameraSnapshotUrl(entityId: string, bust: string | number): string | null {
  if (!cameraScreensaverAvailable()) {
    // TODO(PR C): fetch `/api/camera_proxy/<entity>` from Home Assistant as a blob.
    return null;
  }
  if (!isCameraEntityId(entityId)) return null;
  const base = getIngressBasePath();
  return withDeviceSession(`${base}/beacon-api/ha-camera/${encodeURIComponent(entityId)}?t=${bust}`);
}
