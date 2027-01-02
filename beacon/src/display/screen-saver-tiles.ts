/** Hard cap for screensaver entity tiles (#430). */
export const SCREEN_SAVER_TILE_CAP = 3;

const ENTITY_ID = /^[A-Za-z0-9_]+\.[A-Za-z0-9_-]+$/;
const CAMERA_ENTITY = /^camera\.[A-Za-z0-9_-]+$/;

export function isHaEntityId(value: unknown): value is string {
  return typeof value === 'string' && ENTITY_ID.test(value.trim()) && value.trim().length <= 255;
}

export function isCameraEntityId(value: unknown): value is string {
  return typeof value === 'string' && CAMERA_ENTITY.test(value.trim()) && value.trim().length <= 255;
}

/** Empty or a single camera.* id. Anything else is cleared. */
export function normalizeScreenSaverCameraEntity(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return isCameraEntityId(trimmed) ? trimmed : '';
}

/**
 * Up to three unique Home Assistant entity ids. Tiles show general entity
 * state, not only cameras. Extra, duplicate, and invalid ids are dropped.
 */
export function normalizeScreenSaverTiles(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const tiles: string[] = [];
  for (const item of value) {
    if (!isHaEntityId(item)) continue;
    const id = item.trim();
    if (seen.has(id)) continue;
    seen.add(id);
    tiles.push(id);
    if (tiles.length >= SCREEN_SAVER_TILE_CAP) break;
  }
  return tiles;
}
