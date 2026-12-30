/**
 * Native HTTP with manual redirect following.
 *
 * DirectHttp uses URLSession on iOS and OkHttp on Android. Both accept
 * PROPFIND and REPORT, and neither follows redirects, so Authorization is
 * never replayed onto a host that failed the allowlist.
 * Web/HA builds never call this for calendar providers.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import type { HostPolicy } from './hosts';
import { redactSecrets } from './redact';

export interface NativeHttpRequest {
  url: string;
  method: string;
  headers?: Record<string, string>;
  data?: string;
}

export interface NativeHttpResponse {
  status: number;
  headers: Record<string, string>;
  data: string;
  url: string;
}

export type HttpTransport = (req: NativeHttpRequest & { disableRedirects: boolean }) => Promise<NativeHttpResponse>;

let transportOverride: HttpTransport | null = null;

export function setHttpTransportForTests(transport: HttpTransport | null): void {
  transportOverride = transport;
}

function headerMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string') out[key.toLowerCase()] = value;
    else if (Array.isArray(value) && typeof value[0] === 'string') out[key.toLowerCase()] = value[0];
  }
  return out;
}

interface DirectHttpPlugin {
  request(options: {
    url: string;
    method: string;
    headers?: Record<string, string>;
    data?: string;
  }): Promise<{ status: number; headers: Record<string, string>; data: string; url: string }>;
}

const DirectHttp = registerPlugin<DirectHttpPlugin>('DirectHttp');

async function defaultTransport(
  req: NativeHttpRequest & { disableRedirects: boolean },
): Promise<NativeHttpResponse> {
  if (!Capacitor.isNativePlatform() && !transportOverride) {
    throw new Error('native_http_required');
  }
  // DirectHttp accepts PROPFIND/REPORT on Android and iOS and never follows
  // redirects. CapacitorHttp on Android uses HttpURLConnection, which rejects
  // those WebDAV methods.
  const res = await DirectHttp.request({
    url: req.url,
    method: req.method,
    headers: req.headers,
    data: req.data,
  });
  const data = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
  return {
    status: res.status,
    headers: headerMap(res.headers),
    data,
    url: res.url || req.url,
  };
}

function resolveRedirect(current: string, location: string): string {
  return new URL(location, current).toString();
}

const MAX_REDIRECTS = 5;

/**
 * Perform a request, following redirects only when the next URL passes `policy`.
 * Credentials in headers are sent only after the policy accepts the URL.
 */
export async function requestAllowlisted(
  req: NativeHttpRequest,
  policy: HostPolicy,
): Promise<NativeHttpResponse> {
  const send = transportOverride || defaultTransport;
  let url = policy(req.url).toString();
  let method = req.method.toUpperCase();
  let data = req.data;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    policy(url);
    const res = await send({
      url,
      method,
      headers: req.headers,
      data,
      disableRedirects: true,
    });
    if (res.status < 300 || res.status >= 400) {
      return { ...res, url };
    }
    const location = res.headers.location || res.headers.Location;
    if (!location) return { ...res, url };
    let next: string;
    try {
      next = resolveRedirect(url, location);
      policy(next);
    } catch (err) {
      throw new Error(redactSecrets(err instanceof Error ? err.message : 'redirect_blocked'));
    }
    // 303 becomes GET. 301/302 keep PROPFIND and REPORT so a CalDAV redirect
    // repeats the same method and body on the allowlisted host.
    if (res.status === 303) {
      method = 'GET';
      data = undefined;
    } else if ((res.status === 301 || res.status === 302) && method !== 'GET' && method !== 'HEAD' && method !== 'PROPFIND' && method !== 'REPORT') {
      method = 'GET';
      data = undefined;
    }
    url = next;
  }
  throw new Error('too_many_redirects');
}
