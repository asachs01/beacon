/**
 * Beacon device session for native shells.
 *
 * Browsers keep the session in an httpOnly cookie set by POST /beacon-auth/pair.
 * Capacitor webviews do not always keep that cookie, so the pair response
 * also returns the token. Native code stores it with Capacitor Preferences
 * (`beacon_device_session`) and sends it as `Authorization: Bearer` on fetch
 * and as the `session` query on Beacon websockets (`/beacon-ws/ha`,
 * `/beacon-ws/intercom`) and same-origin media URLs
 * (image tags cannot set a header). The web app does not put the token in
 * localStorage.
 *
 * The token is sent only to Beacon's own origin. That is the page origin
 * when Beacon served the page, or the stored add-on origin in native
 * add-on mode. Exact origin match: scheme, host, and port. A different
 * host, a different port, or a host that only begins with the add-on host
 * never receives the token.
 *
 * Manual test (Android add-on mode):
 * 1. Choose "I run the Beacon add-on" and enter http://homeassistant.local:3000.
 * 2. Pair with a family PIN or the 6-digit code from the add-on log.
 * 3. Force-quit the app and reopen it. The dashboard should load without
 *    asking to pair again, and its data should match the add-on.
 * 4. In Settings → Devices, revoke that device. The next request should
 *    return to the pairing screen, including a websocket that was open.
 */

import { Capacitor } from '@capacitor/core';
import { browserOrigin, isBeaconOwnOrigin, rewriteAddonUrl } from './addon-connection';
import { getSecureItem, removeSecureItem, setSecureItem } from './secure-storage';

export const DEVICE_SESSION_KEY = 'beacon_device_session';
export const PAIRING_REQUIRED_EVENT = 'beacon-pairing-required';

let memoryToken: string | null = null;
let fetchInstalled = false;
let nativeFetch: typeof window.fetch | null = null;
let nativeWebSocket: typeof WebSocket | null = null;

export function getDeviceSessionToken(): string | null {
  return memoryToken;
}

export function setDeviceSessionToken(token: string | null): void {
  memoryToken = token;
}

export async function loadDeviceSession(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  memoryToken = await getSecureItem(DEVICE_SESSION_KEY);
}

export async function saveDeviceSession(token: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  memoryToken = token;
  await setSecureItem(DEVICE_SESSION_KEY, token);
}

export async function clearDeviceSession(): Promise<void> {
  memoryToken = null;
  if (Capacitor.isNativePlatform()) {
    await removeSecureItem(DEVICE_SESSION_KEY);
  }
}

function absoluteTargetsBeacon(url: string): boolean {
  try {
    const base = typeof window !== 'undefined' ? window.location.href : 'http://beacon.invalid/';
    return isBeaconOwnOrigin(browserOrigin(new URL(url, base)));
  } catch {
    return false;
  }
}

/** Attach the native session token to a Beacon URL. Other hosts are unchanged. */
export function withDeviceSession(url: string): string {
  const rewritten = rewriteAddonUrl(url);
  const token = memoryToken;
  if (!token || !rewritten) return rewritten;
  if (rewritten.startsWith('data:') || rewritten.startsWith('blob:')) return rewritten;
  if (/^[a-z][a-z0-9+.-]*:/i.test(rewritten)) {
    try {
      const parsed = new URL(rewritten);
      if (!isBeaconOwnOrigin(browserOrigin(parsed))) return rewritten;
      parsed.searchParams.set('session', token);
      return parsed.toString();
    } catch {
      return rewritten;
    }
  }
  // A relative URL is this page. In add-on mode the page origin is the
  // webview, which is not Beacon, so a path we did not rewrite stays bare.
  const pageOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  if (!isBeaconOwnOrigin(pageOrigin)) return rewritten;
  const [base, hash = ''] = rewritten.split('#');
  const join = base.includes('?') ? '&' : '?';
  const next = `${base}${join}session=${encodeURIComponent(token)}`;
  return hash ? `${next}#${hash}` : next;
}

/** Websocket URLs on Beacon's origin use ws/wss even if a caller passed http. */
function websocketUrl(url: string): string {
  const next = withDeviceSession(url);
  try {
    const base = typeof window !== 'undefined' ? window.location.href : 'http://beacon.invalid/';
    const parsed = new URL(next, base);
    if (!isBeaconOwnOrigin(browserOrigin(parsed))) return next;
    if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
    else if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
    return parsed.toString();
  } catch {
    return next;
  }
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

/** Test hook. Restores fetch and WebSocket if this module wrapped them. */
export function resetDeviceSessionFetchForTests(): void {
  if (typeof window !== 'undefined') {
    if (nativeFetch) window.fetch = nativeFetch;
    if (nativeWebSocket) window.WebSocket = nativeWebSocket;
  }
  nativeFetch = null;
  nativeWebSocket = null;
  fetchInstalled = false;
}

export function installDeviceSessionFetch(): void {
  if (fetchInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  fetchInstalled = true;
  nativeFetch = window.fetch.bind(window);
  const original = nativeFetch;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const current = requestUrl(input);
    const rewritten = rewriteAddonUrl(current);
    let nextInput: RequestInfo | URL = input;
    if (rewritten !== current) {
      nextInput = input instanceof Request ? new Request(rewritten, input) : rewritten;
    }
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    const finalUrl = requestUrl(nextInput);
    if (memoryToken && !headers.has('Authorization') && absoluteTargetsBeacon(finalUrl)) {
      headers.set('Authorization', `Bearer ${memoryToken}`);
    }
    const response = await original(nextInput, { ...init, headers });
    if (response.status === 401 && absoluteTargetsBeacon(finalUrl)) {
      void response.clone().json().then((body) => {
        if (body && body.error === 'pairing_required') {
          void clearDeviceSession();
          window.dispatchEvent(new CustomEvent(PAIRING_REQUIRED_EVENT));
        }
      }).catch(() => { /* not JSON */ });
    }
    return response;
  };

  if (typeof window.WebSocket === 'function' && !nativeWebSocket) {
    const NativeWebSocket = window.WebSocket;
    nativeWebSocket = NativeWebSocket;
    const Wrapped = function BeaconWebSocket(
      this: unknown,
      url: string | URL,
      protocols?: string | string[],
    ) {
      const raw = typeof url === 'string' ? url : url.toString();
      const next = websocketUrl(raw);
      if (protocols === undefined) return new NativeWebSocket(next);
      return new NativeWebSocket(next, protocols);
    } as unknown as typeof WebSocket;
    Wrapped.prototype = NativeWebSocket.prototype;
    const constants = Wrapped as unknown as Record<string, number>;
    constants.CONNECTING = NativeWebSocket.CONNECTING;
    constants.OPEN = NativeWebSocket.OPEN;
    constants.CLOSING = NativeWebSocket.CLOSING;
    constants.CLOSED = NativeWebSocket.CLOSED;
    window.WebSocket = Wrapped;
  }
}
