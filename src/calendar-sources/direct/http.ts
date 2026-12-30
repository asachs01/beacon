/**
 * Native HTTP with manual redirect following.
 *
 * CapacitorHttp uses URLSession / OkHttp. Automatic redirects are disabled so
 * Authorization is never replayed onto a host that failed the allowlist.
 * Web/HA builds never call this for calendar providers.
 */

import { Capacitor, CapacitorHttp } from '@capacitor/core';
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

async function defaultTransport(
  req: NativeHttpRequest & { disableRedirects: boolean },
): Promise<NativeHttpResponse> {
  if (!Capacitor.isNativePlatform() && !transportOverride) {
    throw new Error('native_http_required');
  }
  const res = await CapacitorHttp.request({
    url: req.url,
    method: req.method,
    headers: req.headers,
    data: req.data,
    disableRedirects: true,
    responseType: 'text',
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
    // 303 always becomes GET; 301/302 historically do too. 307/308 keep method.
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method !== 'GET' && method !== 'HEAD')) {
      method = 'GET';
      data = undefined;
    }
    url = next;
  }
  throw new Error('too_many_redirects');
}
