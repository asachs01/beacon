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

/**
 * Result of reading one key from the add-on server (no localStorage).
 * `empty` means nothing is stored (HTTP 404 or a null body).
 * `unavailable` means a network error or 5xx: keep the last good copy and do not write.
 */
export type ServerDataLoad<T> =
  | { status: 'ok'; data: T }
  | { status: 'empty' }
  | { status: 'unavailable' };

/** Read from the add-on server without consulting or updating localStorage. */
export async function loadServerDataResult<T>(key: string): Promise<ServerDataLoad<T>> {
  if (!isAddOn() || isOnDeviceMode()) return { status: 'empty' };
  try {
    const base = getIngressBasePath();
    const res = await fetch(`${base}/beacon-data/${key}`);
    if (res.status === 404) return { status: 'empty' };
    if (res.status >= 500) return { status: 'unavailable' };
    if (!res.ok) return { status: 'unavailable' };
    const data = await res.json();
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
