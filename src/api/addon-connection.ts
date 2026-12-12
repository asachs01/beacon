/**
 * Native connection to a Beacon add-on.
 *
 * The Capacitor shell is served from https://localhost (Android) or
 * capacitor://localhost (iOS). In add-on mode the stored base URL is the
 * Beacon server (for example http://homeassistant.local:3000). That origin,
 * and only that origin, is Beacon's own: API, websocket, and media URLs are
 * rewritten onto it, and the device-session token is attached only there.
 *
 * Comparison is the URL origin (scheme, host, and port). A lookalike host
 * such as homeassistant.local:3000.evil.com does not match.
 */

import { Capacitor } from '@capacitor/core';
import { getSecureItem, removeSecureItem, setSecureItem, StorageKeys } from './secure-storage';

export const ADDON_BASE_URL_KEY = 'beacon_addon_base_url';
export const CONNECTION_MODE_KEY = 'beacon_connection_mode';

export type ConnectionMode = 'addon' | 'direct';

let addonBaseUrl: string | null = null;

export function normalizeAddonBaseUrl(url: string): string {
  const parsed = new URL(url.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Beacon add-on URL must be http or https');
  }
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString().replace(/\/$/, '');
}

export function getAddonBaseUrl(): string | null {
  return addonBaseUrl;
}

/** Remember the base URL for this page load. Persistence is saveAddonConnection. */
export function setAddonBaseUrl(url: string | null): void {
  if (!url) {
    addonBaseUrl = null;
    return;
  }
  try {
    addonBaseUrl = normalizeAddonBaseUrl(url);
  } catch {
    addonBaseUrl = null;
  }
}

/**
 * Origin a browser assigns to this URL. WebSocket schemes map to http/https
 * (ws → http, wss → https). Some runtimes still report `ws://host` as the
 * origin string; the mapped origin is what exact-origin checks must use.
 */
export function browserOrigin(url: URL): string {
  if (url.protocol === 'ws:') return `http://${url.host}`;
  if (url.protocol === 'wss:') return `https://${url.host}`;
  return url.origin;
}

export function addonOrigin(base: string | null = addonBaseUrl): string | null {
  if (!base) return null;
  try {
    return new URL(base).origin;
  } catch {
    return null;
  }
}

/**
 * True when `origin` is exactly Beacon's own origin.
 * With a stored add-on URL, that is the add-on origin and nothing else
 * (not the webview, and not a host that merely starts with the same text).
 * Without one, the page that Beacon itself served is its own origin.
 */
export function isBeaconOwnOrigin(origin: string): boolean {
  if (!origin) return false;
  const addon = addonOrigin();
  if (addon) return origin === addon;
  if (typeof window === 'undefined' || !window.location) return false;
  return origin === window.location.origin;
}

/**
 * HTTPS page calling an HTTP URL. Browsers block that fetch as mixed content.
 * Native shells do not: Capacitor Android sets allowMixedContent and the
 * manifest sets usesCleartextTraffic, and CapacitorHttp uses the platform
 * HTTP stack. On Capacitor.isNativePlatform(), do not treat a true result as
 * the reason a request failed.
 */
export function isMixedContentUrl(targetUrl: string, pageProtocol?: string): boolean {
  const protocol = pageProtocol ?? (typeof window !== 'undefined' ? window.location.protocol : 'http:');
  return protocol === 'https:' && /^http:\/\//i.test(targetUrl.trim());
}

function isBeaconPath(pathname: string): boolean {
  return pathname === '/api'
    || pathname.startsWith('/api/')
    || pathname.startsWith('/beacon-api/')
    || pathname.startsWith('/beacon-auth/')
    || pathname.startsWith('/beacon-data/')
    || pathname.startsWith('/beacon-action/')
    || pathname.startsWith('/beacon-ws/');
}

/**
 * Point a Beacon /api, /beacon-*, or websocket URL at the stored add-on.
 * Absolute URLs on any other origin are returned unchanged.
 */
export function rewriteAddonUrl(url: string): string {
  const base = getAddonBaseUrl();
  if (!base || !url || url.startsWith('data:') || url.startsWith('blob:')) return url;

  let addon: URL;
  try {
    addon = new URL(base);
  } catch {
    return url;
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(url);
  let parsed: URL;
  try {
    parsed = hasScheme ? new URL(url) : new URL(url, 'http://beacon.invalid');
  } catch {
    return url;
  }
  if (!isBeaconPath(parsed.pathname)) return url;

  if (hasScheme) {
    const origin = browserOrigin(parsed);
    if (origin === addon.origin) return url;
    const page = typeof window !== 'undefined' ? window.location.origin : '';
    if (!page || origin !== page) return url;
  }

  const next = new URL(addon.href);
  if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
    next.protocol = addon.protocol === 'https:' ? 'wss:' : 'ws:';
  }
  const basePath = addon.pathname.replace(/\/$/, '');
  next.pathname = `${basePath}${parsed.pathname}`;
  next.search = parsed.search;
  next.hash = parsed.hash;
  return next.toString();
}

export async function loadAddonConnection(): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    addonBaseUrl = null;
    return;
  }
  const [mode, url] = await Promise.all([
    getSecureItem(CONNECTION_MODE_KEY),
    getSecureItem(ADDON_BASE_URL_KEY),
  ]);
  if (mode === 'addon' && url) setAddonBaseUrl(url);
  else addonBaseUrl = null;
}

/** Persist add-on mode. No Home Assistant long-lived token is stored. */
export async function saveAddonConnection(url: string): Promise<void> {
  const normalized = normalizeAddonBaseUrl(url);
  addonBaseUrl = normalized;
  await Promise.all([
    setSecureItem(CONNECTION_MODE_KEY, 'addon'),
    setSecureItem(ADDON_BASE_URL_KEY, normalized),
    setSecureItem(StorageKeys.ONBOARDED, 'true'),
    removeSecureItem(StorageKeys.HA_URL),
    removeSecureItem(StorageKeys.HA_TOKEN),
    removeSecureItem(StorageKeys.HA_REFRESH_TOKEN),
  ]);
}

export async function clearAddonConnection(): Promise<void> {
  addonBaseUrl = null;
  await Promise.all([
    removeSecureItem(CONNECTION_MODE_KEY),
    removeSecureItem(ADDON_BASE_URL_KEY),
  ]);
}
