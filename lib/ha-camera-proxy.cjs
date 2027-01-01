'use strict';

/**
 * Camera snapshots for the screensaver (#430).
 *
 * The browser never talks to Home Assistant's /api/camera_proxy directly.
 * Beacon's server fetches one still with the server-side token and returns
 * image/* only. This module only parses the public Beacon path.
 */

const CAMERA_ROUTE = '/beacon-api/ha-camera';
const CAMERA_ENTITY = /^camera\.[A-Za-z0-9_-]+$/;
const MAX_ENTITY_LENGTH = 255;

function isCameraEntityId(value) {
  return typeof value === 'string'
    && value.length <= MAX_ENTITY_LENGTH
    && CAMERA_ENTITY.test(value);
}

/**
 * GET /beacon-api/ha-camera/<entity_id>?t=...
 * Returns the camera entity id, or null when the path is not a single
 * camera.* id. Only the cache-bust `t` query is allowed. Unlike ha-media
 * (img tags still use `?session=` via withDeviceSession), camera stills are
 * fetched with the Beacon cookie or Authorization header and shown as blob
 * URLs, so the session must not appear in the image URL.
 */
function haCameraEntityFromUrl(rawUrl) {
  const value = String(rawUrl || '');
  const queryAt = value.indexOf('?');
  const pathPart = queryAt === -1 ? value : value.slice(0, queryAt);
  const query = queryAt === -1 ? '' : value.slice(queryAt + 1);
  if (!pathPart.startsWith(`${CAMERA_ROUTE}/`)) return null;
  const rest = pathPart.slice(CAMERA_ROUTE.length + 1);
  if (!rest || rest.includes('/')) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(rest);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('/')) return null;
  if (decoded.split('/').some((segment) => segment === '..' || segment === '.')) return null;
  if (!isCameraEntityId(decoded)) return null;
  if (query) {
    const params = new URLSearchParams(query);
    if ([...params.keys()].some((key) => key !== 't')) return null;
  }
  return decoded;
}

module.exports = {
  CAMERA_ROUTE,
  haCameraEntityFromUrl,
  isCameraEntityId,
};
