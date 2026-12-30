/**
 * Salted slow PIN hashing for on-device mode (Web Crypto PBKDF2).
 * Format: pbkdf2$sha256$iterations$saltB64$hashB64
 * Never stores or returns plaintext.
 */

import { normalizePin } from '../display/hidden-gesture';

export const ON_DEVICE_PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

function bytesToB64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

function b64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

async function deriveKey(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: salt.buffer as ArrayBuffer,
      iterations,
    },
    baseKey,
    KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

export function parseOnDevicePinHash(pinHash: string): {
  iterations: number;
  salt: Uint8Array;
  hash: Uint8Array;
} | null {
  const parts = String(pinHash || '').split('$');
  if (parts.length !== 5 || parts[0] !== 'pbkdf2' || parts[1] !== 'sha256') return null;
  const iterations = Number(parts[2]);
  if (!Number.isFinite(iterations) || iterations < 10_000) return null;
  try {
    const salt = b64ToBytes(parts[3]!);
    const hash = b64ToBytes(parts[4]!);
    if (salt.length !== SALT_BYTES || hash.length !== KEY_BYTES) return null;
    return { iterations, salt, hash };
  } catch {
    return null;
  }
}

export async function hashOnDevicePin(pin: string): Promise<string> {
  const normalized = normalizePin(pin);
  if (normalized.length < 4) throw new Error('empty_pin');
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const key = await deriveKey(normalized, salt, ON_DEVICE_PBKDF2_ITERATIONS);
  return `pbkdf2$sha256$${ON_DEVICE_PBKDF2_ITERATIONS}$${bytesToB64(salt)}$${bytesToB64(key)}`;
}

/**
 * Verify a PIN against a stored hash. Malformed hashes still run PBKDF2 so
 * the reject path is not a fast tell. Fail closed on crypto errors.
 */
export async function verifyOnDevicePinHash(pin: string, pinHash: string): Promise<boolean> {
  const entered = normalizePin(pin);
  const parsed = parseOnDevicePinHash(pinHash);
  try {
    if (!parsed) {
      const dummySalt = new Uint8Array(SALT_BYTES).fill(1);
      const dummy = await deriveKey(entered || '0', dummySalt, ON_DEVICE_PBKDF2_ITERATIONS);
      return timingSafeEqual(dummy, new Uint8Array(KEY_BYTES).fill(2)) && false;
    }
    const key = await deriveKey(entered, parsed.salt, parsed.iterations);
    return timingSafeEqual(key, parsed.hash);
  } catch {
    return false;
  }
}

/** Stable non-secret fingerprint for guest session invalidation. */
export function pinHashConfigToken(pinHash: string): string {
  let hash = 0x811c9dc5;
  const source = `beacon-on-device-guest-v1:${pinHash}`;
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `od:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}
