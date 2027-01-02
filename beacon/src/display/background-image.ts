import { withDeviceSession } from '../api/device-session';
import { deleteOnDeviceBlob, readOnDeviceBlobDataUrl, storeOnDeviceBlob } from '../on-device/blobs';
import { isOnDeviceMode } from '../on-device/mode';
import { getIngressBasePath } from '../utils/ha-env';

/** Longest edge sent to the server. Big enough for a 4K wall panel, small enough to upload quickly. */
const MAX_EDGE = 2560;
const JPEG_QUALITY = 0.82;

export const BACKGROUND_STRENGTH_MIN = 10;
export const BACKGROUND_STRENGTH_MAX = 100;
export const BACKGROUND_STRENGTH_DEFAULT = 35;
export const BACKGROUND_BLUR_MAX = 20;

const IMAGE_ID = /^[a-f0-9]{16}$/;

export type BackgroundSlot = 'landscape' | 'portrait';

export interface BackgroundImageSettings {
  /** Landscape picture, also used on portrait screens when no portrait picture is set. */
  backgroundImage: string;
  /** Optional picture for screens taller than they are wide. */
  backgroundImagePortrait: string;
  backgroundImageStrength: number;
  backgroundImageBlur: number;
}

/**
 * Most of the picture that may show through behind dashboard text. At this
 * share every theme's primary text clears WCAG AA even over pure black or pure
 * white pixels (see styles/theme-contrast.test.ts).
 */
export const BACKGROUND_TEXT_MAX_SHARE = 0.25;

/**
 * Opacity (0 to 1) of the theme-coloured scrim behind dashboard text. It stays
 * at 0 while the strength itself is under the cap, then grows with the slider.
 */
export function backgroundScrimOpacity(strength: number): number {
  // A bad stored value must never produce a NaN scrim (that leaves text unprotected),
  // so treat it as full strength, which gives the strongest scrim.
  const safe = Number.isFinite(strength) ? Math.min(100, Math.max(0, strength)) : 100;
  const share = safe / 100;
  return share <= BACKGROUND_TEXT_MAX_SHARE ? 0 : 1 - BACKGROUND_TEXT_MAX_SHARE / share;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.round(Math.min(max, Math.max(min, n)));
}

/** Drop anything that is not a stored image id, and keep the sliders in range. */
function imageId(value: unknown): string {
  return typeof value === 'string' && IMAGE_ID.test(value) ? value : '';
}

export function normalizeBackgroundImageSettings(settings: Partial<BackgroundImageSettings>): BackgroundImageSettings {
  return {
    backgroundImage: imageId(settings.backgroundImage),
    backgroundImagePortrait: imageId(settings.backgroundImagePortrait),
    backgroundImageStrength: clampNumber(
      settings.backgroundImageStrength,
      BACKGROUND_STRENGTH_MIN,
      BACKGROUND_STRENGTH_MAX,
      BACKGROUND_STRENGTH_DEFAULT,
    ),
    backgroundImageBlur: clampNumber(settings.backgroundImageBlur, 0, BACKGROUND_BLUR_MAX, 0),
  };
}

/** Beacon path on the right host (ingress prefix, or this origin). */
function beaconUrl(path: string): string {
  const base = getIngressBasePath().replace(/\/$/, '');
  return `${base}${path}`;
}

/**
 * URL for the stored image. Image tags and CSS cannot send Authorization,
 * so on the native app the device session goes in the query, as for kid photos.
 * On-device mode resolves ids through IndexedDB asynchronously; callers that
 * need the data URL should use `resolveBackgroundImageUrl`.
 */
export function backgroundImageUrl(id: string): string {
  if (!IMAGE_ID.test(id)) return '';
  if (isOnDeviceMode()) {
    // Placeholder path; BackgroundImage resolves the real data URL on mount.
    return `on-device://background/${id}`;
  }
  return withDeviceSession(beaconUrl(`/beacon-data/background-image/${id}`));
}

/** Resolve a background id to a displayable URL (data URL in on-device mode). */
export async function resolveBackgroundImageUrl(id: string): Promise<string> {
  if (!IMAGE_ID.test(id)) return '';
  if (isOnDeviceMode()) {
    return (await readOnDeviceBlobDataUrl(id)) || '';
  }
  return backgroundImageUrl(id);
}

/** Shrink a picked photo to MAX_EDGE and re-encode it as JPEG. */
export function downscaleBackgroundImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('canvas'));
        return;
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', JPEG_QUALITY));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image'));
    };
    image.src = url;
  });
}

/** Upload a data URL for one slot. Resolves to the new image id. The server removes that slot's previous image. */
export async function uploadBackgroundImage(dataUrl: string, slot: BackgroundSlot = 'landscape'): Promise<string> {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new Error('image');
  if (isOnDeviceMode()) {
    void slot;
    return storeOnDeviceBlob(dataUrl, 'background');
  }
  const res = await fetch(beaconUrl('/beacon-data/background-image'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contentType: match[1], data: match[2], slot }),
  });
  if (!res.ok) throw new Error(res.status === 413 ? 'size' : 'upload');
  const body = await res.json() as { id?: string };
  if (!body.id || !IMAGE_ID.test(body.id)) throw new Error('upload');
  return body.id;
}

/** Remove the stored file. A failure is ignored: clearing the setting already hides it. */
export async function deleteBackgroundImage(id: string): Promise<void> {
  if (!IMAGE_ID.test(id)) return;
  if (isOnDeviceMode()) {
    try {
      await deleteOnDeviceBlob(id);
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    await fetch(beaconUrl(`/beacon-data/background-image/${id}`), { method: 'DELETE' });
  } catch {
    // The next upload replaces the file anyway.
  }
}
