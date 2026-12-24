/**
 * Home Assistant reachability as reported by Beacon's server.
 *
 * The browser never holds the Supervisor or long-lived token in add-on /
 * standalone proxy mode. Settings and useHomeAssistant ask this endpoint
 * instead of assuming the proxy means Home Assistant is up.
 */
import { getIngressBasePath } from '../utils/ha-env';

export const HA_STATUS_PATH = '/beacon-api/ha-status';

export type HaConnectionStatus =
  | 'connected'
  | 'disconnected'
  | 'not_configured'
  | 'not_reachable';

export interface HaStatus {
  configured: boolean;
  ok: boolean;
  mode: 'addon' | 'standalone';
}

export function haStatusUrl(): string {
  return `${getIngressBasePath()}${HA_STATUS_PATH}`;
}

export function coerceHaStatus(value: unknown): HaStatus | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.configured !== 'boolean' || typeof row.ok !== 'boolean') return null;
  const mode = row.mode === 'addon' || row.mode === 'standalone' ? row.mode : null;
  if (!mode) return null;
  return { configured: row.configured, ok: row.ok, mode };
}

/** Map a status payload to the Settings label state. */
export function haConnectionStatusFromPayload(status: HaStatus | null): HaConnectionStatus {
  if (!status) return 'disconnected';
  if (!status.configured) return 'not_configured';
  if (!status.ok) return 'not_reachable';
  return 'connected';
}

/** Fetch once. Never rejects; null means the response was unusable. */
export async function fetchHaStatus(signal?: AbortSignal): Promise<HaStatus | null> {
  try {
    const res = await fetch(haStatusUrl(), { cache: 'no-store', signal });
    if (!res.ok) return null;
    return coerceHaStatus(await res.json());
  } catch {
    return null;
  }
}
