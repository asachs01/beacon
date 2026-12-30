import { withDeviceSession } from '../../api/device-session';
import { storeOnDeviceBlob, readOnDeviceBlobDataUrl } from '../../on-device/blobs';
import { isOnDeviceMode } from '../../on-device/mode';
import { getIngressBasePath } from '../../utils/ha-env';
import { kidPhotoSrc } from './kid-model';

const MAX_EDGE = 512;

/**
 * Beacon path on the right host.
 * Native add-on mode: the stored server URL (the page itself is the
 * Capacitor origin). Ingress: the ingress prefix. Web: empty, so the
 * path stays on this origin.
 */
function beaconUrl(path: string): string {
  const base = getIngressBasePath().replace(/\/$/, '');
  return `${base}${path}`;
}

/** Shrink a picked photo so the upload stays under the server body limit. */
export function downscaleKidPhoto(file: File): Promise<string> {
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
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image'));
    };
    image.src = url;
  });
}

/**
 * Store a data URL on the Beacon server when it is reachable.
 * Otherwise keep the data URL on the chore or step.
 * The device-session fetch wrapper adds Authorization on the paired origin.
 */
export async function storeKidPhoto(dataUrl: string): Promise<string> {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return dataUrl;
  if (isOnDeviceMode()) {
    try {
      return await storeOnDeviceBlob(dataUrl, 'kid-photo');
    } catch {
      return dataUrl;
    }
  }
  try {
    const res = await fetch(beaconUrl('/beacon-data/kid-photo'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contentType: match[1], data: match[2] }),
    });
    if (!res.ok) return dataUrl;
    const body = await res.json() as { id?: string };
    return body.id || dataUrl;
  } catch {
    return dataUrl;
  }
}

/**
 * URL for an <img>. Same host rules as the upload.
 * Image tags cannot set Authorization, so on the native app the device
 * session is added as a query, the same way other Beacon media is loaded.
 * On-device mode keeps data URLs inline, or uses a blob id resolved via
 * `resolveKidPhotoImageUrl` when needed.
 */
export function kidPhotoImageUrl(photo: string | undefined): string | undefined {
  const src = kidPhotoSrc(photo);
  if (!src || src.startsWith('data:')) return src;
  if (isOnDeviceMode()) {
    const fromPath = /^\/beacon-data\/kid-photo\/([a-f0-9]{16})$/.exec(src);
    if (fromPath) return `on-device://kid-photo/${fromPath[1]}`;
    if (photo && /^[a-f0-9]{16}$/.test(photo)) return `on-device://kid-photo/${photo}`;
  }
  return withDeviceSession(beaconUrl(src));
}

/** Resolve a kid photo id or path to a displayable URL. */
export async function resolveKidPhotoImageUrl(photo: string | undefined): Promise<string | undefined> {
  const immediate = kidPhotoImageUrl(photo);
  if (!immediate) return undefined;
  if (!immediate.startsWith('on-device://kid-photo/')) return immediate;
  const id = immediate.slice('on-device://kid-photo/'.length);
  return (await readOnDeviceBlobDataUrl(id)) || undefined;
}
