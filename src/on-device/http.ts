import { Capacitor, CapacitorHttp } from '@capacitor/core';

/**
 * Fetch a text body. Native Capacitor uses CapacitorHttp (no CORS).
 * Web uses standard fetch.
 */
export async function fetchText(url: string, init?: { headers?: Record<string, string> }): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url,
      headers: init?.headers,
      responseType: 'text',
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    return typeof res.data === 'string' ? res.data : String(res.data ?? '');
  }
  const res = await fetch(url, { headers: init?.headers, cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/**
 * Fetch JSON. Native Capacitor uses CapacitorHttp; web uses fetch.
 */
export async function fetchJson<T>(url: string): Promise<T> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({ url, responseType: 'json' });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.data as T;
  }
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}
