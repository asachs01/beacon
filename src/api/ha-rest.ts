/**
 * Shared helpers for HA REST API calls.
 *
 * In add-on mode (proxy), API calls go through the ingress path to the
 * add-on's server.cjs, which forwards allowlisted /api/* requests to
 * http://supervisor/core with SUPERVISOR_TOKEN. No browser-side auth needed.
 *
 * In standalone mode, API calls go directly to the HA instance with a
 * user-provided long-lived access token.
 */
import { getConfig } from '../config';
import { isAddOn, getIngressBasePath } from '../utils/ha-env';

/**
 * Get the base URL for API calls.
 * - Add-on mode: use the ingress base path (e.g. /api/hassio_ingress/<token>)
 * - Standalone mode: use the configured HA URL or current origin
 */
function resolveBaseUrl(): string {
  if (isAddOn()) return getIngressBasePath();

  const config = getConfig();
  if (config.ha_url && !config.ha_url.includes('supervisor')) {
    return config.ha_url.replace(/\/$/, '');
  }

  try {
    if (window !== window.parent) return window.parent.location.origin;
  } catch { /* cross-origin */ }

  return window.location.origin;
}

// Lazy-resolve
let _baseUrl: string | null = null;
let _haToken: string | null = null;

function getBaseUrl() {
  if (!_baseUrl) _baseUrl = resolveBaseUrl();
  return _baseUrl;
}

function getHaToken() {
  if (_haToken === null) _haToken = getConfig().ha_token;
  return _haToken;
}

/**
 * Set the HA token dynamically (e.g. from ingress token request).
 */
export function setHaToken(token: string) {
  _haToken = token;
}

/**
 * Beacon's server has no Home Assistant to call. Callers that show an error
 * should use their own translated text instead of this message.
 */
export class HaNotConfiguredError extends Error {
  constructor() {
    super('Home Assistant is not connected to Beacon yet.');
    this.name = 'HaNotConfiguredError';
  }
}

/**
 * The request got no response: Home Assistant or Beacon is offline, or the
 * page navigated away and the browser cancelled it. Stays a TypeError with the
 * browser's own message so callers that show or check it see no difference.
 */
export class HaUnreachableError extends TypeError {
  constructor(message: string) {
    super(message);
    this.name = 'HaUnreachableError';
  }
}

function rethrowTransportError(err: unknown): never {
  throw err instanceof TypeError ? new HaUnreachableError(err.message) : err;
}

/** True when calls go through a Beacon server that reported no Home Assistant. */
function haMissing(): boolean {
  return isAddOn() && getConfig().ha_configured === false;
}

function haApiError(res: Response, body: unknown): Error {
  const code = body && typeof body === 'object' ? (body as { code?: unknown }).code : null;
  if (code === 'ha_not_configured') return new HaNotConfiguredError();
  return new Error(`HA API ${res.status}: ${res.statusText}`);
}

/**
 * Fetch from the HA REST API.
 * In add-on mode, requests go through the ingress proxy (no auth header needed).
 * In standalone mode, requests go directly to HA with Bearer token.
 */
/**
 * POST multipart form data. Does not set Content-Type, so the browser keeps
 * the multipart boundary. Used for the local media upload Home Assistant
 * requires before an AI Task attachment.
 */
export async function haFormPost(path: string, body: FormData): Promise<unknown> {
  if (haMissing()) throw new HaNotConfiguredError();
  const token = getHaToken();
  const headers: Record<string, string> = {};
  if (token && !isAddOn()) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${getBaseUrl()}${path}`, {
    method: 'POST',
    body,
    headers,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) throw haApiError(res, data);
  return data;
}

export async function haFetch(path: string, options?: RequestInit): Promise<unknown> {
  if (haMissing()) throw new HaNotConfiguredError();
  const token = getHaToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...options?.headers as Record<string, string>,
  };

  // Only add auth header in standalone mode (not add-on proxy)
  if (token && !isAddOn()) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const base = getBaseUrl();
  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
  }).catch(rethrowTransportError);
  if (!res.ok) throw haApiError(res, await res.json().catch(() => null));
  const text = await res.text().catch(rethrowTransportError);
  return text ? JSON.parse(text) : null;
}

/**
 * Call a HA service via the REST API.
 * In add-on mode, uses /beacon-action/service to avoid ingress POST issues.
 */
export async function callHaService(
  domain: string,
  service: string,
  data?: Record<string, unknown>,
  returnResponse = false,
): Promise<unknown> {
  // In add-on mode, route through the dedicated service endpoint
  // (HA ingress proxy can mangle POST bodies on /api/* paths)
  if (haMissing()) throw new HaNotConfiguredError();
  if (isAddOn()) {
    const base = getBaseUrl();
    const res = await fetch(`${base}/beacon-action/service`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain, service, data: data ?? {}, return_response: returnResponse }),
    });
    if (!res.ok) throw new Error(`Service call ${res.status}: ${res.statusText}`);
    return res.json();
  }

  const qs = returnResponse ? '?return_response' : '';
  return haFetch(`/api/services/${domain}/${service}${qs}`, {
    method: 'POST',
    body: JSON.stringify(data ?? {}),
  });
}

/**
 * Fetch a single entity state from the HA REST API.
 */
export async function getEntityState(entityId: string): Promise<{
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
} | null> {
  try {
    return await haFetch(`/api/states/${entityId}`) as {
      entity_id: string;
      state: string;
      attributes: Record<string, unknown>;
    };
  } catch {
    return null;
  }
}

/**
 * Fetch every entity state from the HA REST API (used by HA entity picker
 * UIs and generic entity/sensor cards).
 */
export async function getAllEntityStates(): Promise<Array<{
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
}>> {
  try {
    const states = await haFetch('/api/states') as Array<{
      entity_id: string;
      state: string;
      attributes: Record<string, unknown>;
    }>;
    return states ?? [];
  } catch {
    return [];
  }
}

/** Whether HA API calls should work (Beacon server with Home Assistant, or token configured) */
export function hasToken(): boolean {
  if (isAddOn()) return !haMissing();
  return !!getHaToken();
}

/**
 * Error thrown by callBeaconAction when the add-on server bridge (or HA
 * itself, relayed through it) rejects the request. Carries the HA error
 * `code` when available (e.g. "not_supported" for calendars that don't
 * support event update/delete) so callers can branch on it instead of
 * pattern-matching the message string.
 */
export class BeaconActionError extends Error {
  code: string | null;
  status: number;
  constructor(message: string, code: string | null, status: number) {
    super(message);
    this.name = 'BeaconActionError';
    this.code = code;
    this.status = status;
  }
}

/**
 * POST to one of the add-on server's /beacon-action/* endpoints and return
 * the parsed JSON body — including on error responses, since those bridge
 * endpoints return `{ error, code }` bodies that callers need to inspect
 * (e.g. to detect HA's "not_supported" for calendars lacking event
 * update/delete). Only used in add-on/proxy mode; standalone mode talks to
 * HA directly over WebSocket via HomeAssistantClient instead.
 */
export async function callBeaconAction(path: string, body: Record<string, unknown>): Promise<unknown> {
  const base = getBaseUrl();
  const token = getHaToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token && !isAddOn()) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const message = (data && typeof data === 'object' && 'error' in data)
      ? String((data as { error: unknown }).error)
      : `Beacon action ${path} failed: ${res.status}`;
    const code = (data && typeof data === 'object' && 'code' in data)
      ? (data as { code: string | null }).code
      : null;
    throw new BeaconActionError(message, code, res.status);
  }

  return data;
}
