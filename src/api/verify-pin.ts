/**
 * Ask Beacon whether a family PIN is valid.
 * In on-device mode, verifies against the local salted hash vault instead.
 * A network error, HTTP 5xx, or an 8 second timeout fails closed.
 */
import { isOnDeviceMode } from '../on-device/mode';
import { verifyOnDeviceFamilyPin } from '../on-device/pins';
import { getIngressBasePath } from '../utils/ha-env';

export const VERIFY_PIN_TIMEOUT_MS = 8000;

export type VerifyPinResult =
  | { status: 'accepted'; memberId?: string }
  | { status: 'rejected' }
  | { status: 'unreachable' }
  /** `retryAfter` is whole seconds, when the server says how long the wait is. */
  | { status: 'locked'; retryAfter?: number };

async function lockedResult(res: Response): Promise<VerifyPinResult> {
  const data = await res.json().catch(() => null) as { retryAfter?: unknown } | null;
  const retryAfter = data?.retryAfter;
  return typeof retryAfter === 'number' && retryAfter > 0
    ? { status: 'locked', retryAfter }
    : { status: 'locked' };
}

export async function verifyFamilyPin(pin: string, memberId?: string): Promise<VerifyPinResult> {
  if (isOnDeviceMode()) {
    const local = await verifyOnDeviceFamilyPin(pin, memberId);
    if (local.status === 'accepted') {
      return { status: 'accepted', memberId: local.memberId };
    }
    if (local.status === 'locked') return { status: 'locked' };
    return { status: 'rejected' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFY_PIN_TIMEOUT_MS);
  try {
    const base = getIngressBasePath();
    const body: { pin: string; memberId?: string } = { pin };
    if (memberId) body.memberId = memberId;
    const res = await fetch(`${base}/beacon-auth/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (res.status === 429) return await lockedResult(res);
    if (!res.ok) return { status: 'unreachable' };
    const data = await res.json().catch(() => null) as { ok?: boolean; memberId?: unknown } | null;
    if (data && data.ok === true) {
      return {
        status: 'accepted',
        memberId: typeof data.memberId === 'string' ? data.memberId : undefined,
      };
    }
    return { status: 'rejected' };
  } catch {
    return { status: 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}
