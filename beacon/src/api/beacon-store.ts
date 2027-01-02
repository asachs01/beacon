/**
 * Unified read/write helper for Beacon data persistence.
 *
 * Server (/beacon-data/:key) is the source of truth when running as an
 * HA add-on, including the native app paired to that add-on.
 * localStorage serves as an offline cache and as the primary store during
 * local development (no add-on server).
 */

import { getIngressBasePath, isAddOn } from '../utils/ha-env';
import { isOnDeviceMode } from '../on-device/mode';

/**
 * Read from server first, fall back to localStorage.
 * In non-add-on mode (and always in on-device mode), reads from localStorage only.
 */
export async function loadData<T>(key: string, fallback: T): Promise<T> {
  if (isAddOn() && !isOnDeviceMode()) {
    try {
      const base = getIngressBasePath();
      const res = await fetch(`${base}/beacon-data/${key}`);
      if (res.ok) {
        const data = await res.json();
        if (data !== null) {
          // Cache to localStorage for offline/speed
          localStorage.setItem(key, JSON.stringify(data));
          return data as T;
        }
      }
    } catch {
      /* fall through to localStorage */
    }
  }
  // Fall back to localStorage
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    /* ignore */
  }
  return fallback;
}

/**
 * Read from localStorage only (synchronous, for initial render).
 * Used to provide instant data before the async server fetch completes.
 */
export function loadDataSync<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    /* ignore */
  }
  return fallback;
}

/** Header Beacon sets on its own missing-key response for /beacon-data/:key. */
export const BEACON_STORE_EMPTY_HEADER = 'X-Beacon-Store';
/** Value of {@link BEACON_STORE_EMPTY_HEADER} when the key is not stored. */
export const BEACON_STORE_EMPTY_VALUE = 'empty';
/** Optional JSON `code` for a Beacon-owned 404 missing-key body. */
export const BEACON_DATA_EMPTY_CODE = 'beacon_data_empty';

/**
 * Result of reading one key from the add-on server (no localStorage).
 * `empty` means Beacon confirmed nothing is stored (200 + null, or a marked missing response).
 * `unavailable` means a network error, 5xx, or a bare/HTML 404 from something else:
 * keep the last good copy and do not write.
 */
export type ServerDataLoad<T> =
  | { status: 'ok'; data: T }
  | { status: 'empty' }
  | { status: 'unavailable' };

function hasBeaconEmptyHeader(res: Response): boolean {
  return res.headers.get(BEACON_STORE_EMPTY_HEADER)?.toLowerCase() === BEACON_STORE_EMPTY_VALUE;
}

async function isBeaconMarkedEmpty404(res: Response): Promise<boolean> {
  if (hasBeaconEmptyHeader(res)) return true;
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return false;
  try {
    const body = await res.json() as { code?: string } | null;
    return !!body && typeof body === 'object' && body.code === BEACON_DATA_EMPTY_CODE;
  } catch {
    return false;
  }
}

/** Read from the add-on server without consulting or updating localStorage. */
export async function loadServerDataResult<T>(key: string): Promise<ServerDataLoad<T>> {
  if (!isAddOn() || isOnDeviceMode()) return { status: 'empty' };
  try {
    const base = getIngressBasePath();
    const res = await fetch(`${base}/beacon-data/${key}`);
    if (res.status >= 500) return { status: 'unavailable' };
    if (res.status === 404) {
      // Only Beacon's own missing-key marker is empty. A reverse-proxy HTML/bare
      // 404 must stay unavailable so we never overwrite real server data.
      return (await isBeaconMarkedEmpty404(res))
        ? { status: 'empty' }
        : { status: 'unavailable' };
    }
    if (!res.ok) return { status: 'unavailable' };
    const data = await res.json();
    // Beacon's missing-key response is 200 + JSON null (and X-Beacon-Store: empty).
    return data === null ? { status: 'empty' } : { status: 'ok', data: data as T };
  } catch {
    return { status: 'unavailable' };
  }
}

/**
 * Read from the add-on server without consulting or updating localStorage.
 * Returns null for both "nothing stored" and "could not reach the server".
 * Prefer loadServerDataResult when those two cases must be handled differently.
 */
export async function loadServerData<T>(key: string): Promise<T | null> {
  const result = await loadServerDataResult<T>(key);
  return result.status === 'ok' ? result.data : null;
}

/**
 * Write to localStorage and the server.
 * The PUT stays fire-and-forget unless `awaitServer` is set, which settings
 * uses so an older save cannot finish after a newer one.
 */
export async function saveData<T>(
  key: string,
  data: T,
  options: { browserStorage?: boolean; serverData?: unknown; awaitServer?: boolean } = {},
): Promise<void> {
  if (options.browserStorage !== false) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch {
      /* localStorage unavailable */
    }
  }
  if (!isAddOn() || isOnDeviceMode()) return;
  const base = getIngressBasePath();
  const payload = options.serverData !== undefined ? options.serverData : data;
  const serverWrite = fetch(`${base}/beacon-data/${key}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(async (res) => {
    await res.text().catch(() => {});
  }).catch(() => {
    /* server persistence is best-effort */
  });
  // Settings waits so a newer save cannot finish behind an older one.
  // Other callers keep the previous fire-and-forget timing.
  if (options.awaitServer) await serverWrite;
}
