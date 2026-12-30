/**
 * On-device PIN vault: salted hashes for family members and the guest PIN,
 * plus local attempt limiting. Server-mode PIN behavior is unchanged.
 */

import { normalizePin } from '../display/hidden-gesture';
import { isOnDeviceMode } from './mode';
import {
  hashOnDevicePin,
  pinHashConfigToken,
  verifyOnDevicePinHash,
} from './pin-crypto';
import { loadOnDeviceData, loadOnDeviceSync, saveOnDeviceData } from './store';

export const ON_DEVICE_PIN_VAULT_KEY = 'beacon-on-device-pin-vault';

/** Failures before a lockout begins. */
export const ON_DEVICE_PIN_LOCK_AFTER = 5;
const BASE_LOCKOUT_MS = 30_000;
const MAX_LOCKOUT_MS = 60 * 60 * 1000;

export interface OnDevicePinVault {
  members: Record<string, string>;
  guestPinHash?: string | null;
  attempts: {
    failures: number;
    lockoutLevel: number;
    lockedUntil: number;
  };
}

const EMPTY_VAULT: OnDevicePinVault = {
  members: {},
  guestPinHash: null,
  attempts: { failures: 0, lockoutLevel: 0, lockedUntil: 0 },
};

function normalizeVault(raw: Partial<OnDevicePinVault> | null | undefined): OnDevicePinVault {
  const members: Record<string, string> = {};
  if (raw?.members && typeof raw.members === 'object') {
    for (const [id, hash] of Object.entries(raw.members)) {
      if (typeof id === 'string' && typeof hash === 'string' && hash.startsWith('pbkdf2$')) {
        members[id] = hash;
      }
    }
  }
  const guest = typeof raw?.guestPinHash === 'string' && raw.guestPinHash.startsWith('pbkdf2$')
    ? raw.guestPinHash
    : null;
  const attempts = raw?.attempts && typeof raw.attempts === 'object'
    ? {
      failures: Math.max(0, Number(raw.attempts.failures) || 0),
      lockoutLevel: Math.max(0, Number(raw.attempts.lockoutLevel) || 0),
      lockedUntil: Math.max(0, Number(raw.attempts.lockedUntil) || 0),
    }
    : { failures: 0, lockoutLevel: 0, lockedUntil: 0 };
  return { members, guestPinHash: guest, attempts };
}

export function loadPinVaultSync(): OnDevicePinVault {
  return normalizeVault(loadOnDeviceSync<Partial<OnDevicePinVault>>(ON_DEVICE_PIN_VAULT_KEY, EMPTY_VAULT));
}

export async function loadPinVault(): Promise<OnDevicePinVault> {
  return normalizeVault(await loadOnDeviceData<Partial<OnDevicePinVault>>(ON_DEVICE_PIN_VAULT_KEY, EMPTY_VAULT));
}

async function savePinVault(vault: OnDevicePinVault): Promise<void> {
  await saveOnDeviceData(ON_DEVICE_PIN_VAULT_KEY, normalizeVault(vault));
}

export function isOnDeviceGuestPinSet(): boolean {
  if (!isOnDeviceMode()) return false;
  return !!loadPinVaultSync().guestPinHash;
}

export function onDeviceGuestPinConfigToken(): string {
  const hash = loadPinVaultSync().guestPinHash;
  return hash ? pinHashConfigToken(hash) : 'od:none';
}

export function memberHasOnDevicePin(memberId: string): boolean {
  if (!isOnDeviceMode()) return false;
  return typeof loadPinVaultSync().members[memberId] === 'string';
}

export async function setOnDeviceMemberPin(memberId: string, pin: string): Promise<void> {
  const normalized = normalizePin(pin);
  if (normalized.length < 4) throw new Error('empty_pin');
  const vault = await loadPinVault();
  vault.members[memberId] = await hashOnDevicePin(normalized);
  await savePinVault(vault);
}

export async function clearOnDeviceMemberPin(memberId: string): Promise<void> {
  const vault = await loadPinVault();
  delete vault.members[memberId];
  await savePinVault(vault);
}

export async function setOnDeviceGuestPin(pin: string): Promise<void> {
  const normalized = normalizePin(pin);
  if (normalized.length < 4) throw new Error('empty_pin');
  const vault = await loadPinVault();
  vault.guestPinHash = await hashOnDevicePin(normalized);
  await savePinVault(vault);
}

export async function clearOnDeviceGuestPin(): Promise<void> {
  const vault = await loadPinVault();
  vault.guestPinHash = null;
  await savePinVault(vault);
}

function lockDelayMs(lockoutLevel: number): number {
  return Math.min(BASE_LOCKOUT_MS * (2 ** Math.max(0, lockoutLevel)), MAX_LOCKOUT_MS);
}

export type OnDeviceVerifyResult =
  | { status: 'accepted'; memberId?: string; guest?: boolean }
  | { status: 'rejected' }
  | { status: 'locked' };

async function recordFailure(vault: OnDevicePinVault): Promise<OnDeviceVerifyResult> {
  vault.attempts.failures += 1;
  if (vault.attempts.failures >= ON_DEVICE_PIN_LOCK_AFTER) {
    vault.attempts.lockedUntil = Date.now() + lockDelayMs(vault.attempts.lockoutLevel);
    vault.attempts.lockoutLevel += 1;
    vault.attempts.failures = 0;
    await savePinVault(vault);
    return { status: 'locked' };
  }
  await savePinVault(vault);
  return { status: 'rejected' };
}

async function recordSuccess(vault: OnDevicePinVault): Promise<void> {
  vault.attempts.failures = 0;
  vault.attempts.lockoutLevel = 0;
  vault.attempts.lockedUntil = 0;
  await savePinVault(vault);
}

/**
 * Verify a family (and optional guest) PIN against the on-device vault.
 * Fail closed: crypto errors and missing hashes reject.
 */
export async function verifyOnDeviceFamilyPin(
  pin: string,
  memberId?: string,
): Promise<OnDeviceVerifyResult> {
  if (!isOnDeviceMode()) return { status: 'rejected' };
  const vault = await loadPinVault();
  if (vault.attempts.lockedUntil > Date.now()) return { status: 'locked' };

  const entered = normalizePin(pin);
  if (entered.length < 4) return recordFailure(vault);

  try {
    if (memberId) {
      const hash = vault.members[memberId];
      if (!hash) return recordFailure(vault);
      const ok = await verifyOnDevicePinHash(entered, hash);
      if (!ok) return recordFailure(vault);
      await recordSuccess(vault);
      return { status: 'accepted', memberId };
    }

    for (const [id, hash] of Object.entries(vault.members)) {
      if (await verifyOnDevicePinHash(entered, hash)) {
        await recordSuccess(vault);
        return { status: 'accepted', memberId: id };
      }
    }
    return recordFailure(vault);
  } catch {
    return { status: 'rejected' };
  }
}

export async function verifyOnDeviceGuestPin(pin: string): Promise<OnDeviceVerifyResult> {
  if (!isOnDeviceMode()) return { status: 'rejected' };
  const vault = await loadPinVault();
  if (vault.attempts.lockedUntil > Date.now()) return { status: 'locked' };
  const hash = vault.guestPinHash;
  if (!hash) return { status: 'rejected' };
  const entered = normalizePin(pin);
  if (entered.length < 4) return recordFailure(vault);
  try {
    const ok = await verifyOnDevicePinHash(entered, hash);
    if (!ok) return recordFailure(vault);
    await recordSuccess(vault);
    return { status: 'accepted', guest: true };
  } catch {
    return { status: 'rejected' };
  }
}

/** Collision check only — does not consume attempt budget. */
export async function onDeviceGuestPinMatches(pin: string): Promise<boolean> {
  if (!isOnDeviceMode()) return false;
  const vault = await loadPinVault();
  if (!vault.guestPinHash) return false;
  return verifyOnDevicePinHash(normalizePin(pin), vault.guestPinHash);
}

/**
 * Combined gesture verification: guest PIN first (enter/leave guest), then family.
 * Shares the same attempt counter so brute force is limited either way.
 */
export async function verifyOnDeviceGesturePin(pin: string): Promise<{
  status: 'ok' | 'locked' | 'rejected';
  familyAccepted: boolean;
  guestAccepted: boolean;
  memberId?: string;
}> {
  if (!isOnDeviceMode()) {
    return { status: 'rejected', familyAccepted: false, guestAccepted: false };
  }
  const vault = await loadPinVault();
  if (vault.attempts.lockedUntil > Date.now()) {
    return { status: 'locked', familyAccepted: false, guestAccepted: false };
  }
  const entered = normalizePin(pin);
  if (entered.length < 4) {
    const failed = await recordFailure(vault);
    return {
      status: failed.status === 'locked' ? 'locked' : 'rejected',
      familyAccepted: false,
      guestAccepted: false,
    };
  }

  try {
    if (vault.guestPinHash && await verifyOnDevicePinHash(entered, vault.guestPinHash)) {
      await recordSuccess(vault);
      return { status: 'ok', familyAccepted: false, guestAccepted: true };
    }
    for (const [id, hash] of Object.entries(vault.members)) {
      if (await verifyOnDevicePinHash(entered, hash)) {
        await recordSuccess(vault);
        return { status: 'ok', familyAccepted: true, guestAccepted: false, memberId: id };
      }
    }
    const failed = await recordFailure(vault);
    return {
      status: failed.status === 'locked' ? 'locked' : 'rejected',
      familyAccepted: false,
      guestAccepted: false,
    };
  } catch {
    return { status: 'rejected', familyAccepted: false, guestAccepted: false };
  }
}

/**
 * Prepare vault + member hasPin flags for backup/restore.
 * Plaintext pins are never included. Orphan hasPin without a hash is cleared
 * on restore so a backup cannot permanently lock parents out.
 */
export function sanitizeMembersForOnDeviceBackup(members: unknown): unknown {
  if (!Array.isArray(members)) return members;
  return members.map((row) => {
    if (!row || typeof row !== 'object') return row;
    const next = { ...(row as Record<string, unknown>) };
    delete next.pin;
    delete next.pinHash;
    const id = typeof next.id === 'string' ? next.id : '';
    const vault = loadPinVaultSync();
    next.hasPin = !!(id && vault.members[id]);
    return next;
  });
}

export async function reconcileMembersAfterPinRestore(members: unknown): Promise<unknown> {
  if (!Array.isArray(members)) return members;
  const vault = await loadPinVault();
  return members.map((row) => {
    if (!row || typeof row !== 'object') return row;
    const next = { ...(row as Record<string, unknown>) };
    delete next.pin;
    delete next.pinHash;
    const id = typeof next.id === 'string' ? next.id : '';
    next.hasPin = !!(id && vault.members[id]);
    return next;
  });
}

/** Export vault for backup (hashes only). */
export async function exportPinVaultForBackup(): Promise<OnDevicePinVault> {
  const vault = await loadPinVault();
  return {
    members: { ...vault.members },
    guestPinHash: vault.guestPinHash ?? null,
    // Do not carry lockout state across devices.
    attempts: { failures: 0, lockoutLevel: 0, lockedUntil: 0 },
  };
}

export async function importPinVaultFromBackup(value: unknown): Promise<void> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    await savePinVault(EMPTY_VAULT);
    return;
  }
  const next = normalizeVault(value as Partial<OnDevicePinVault>);
  next.attempts = { failures: 0, lockoutLevel: 0, lockedUntil: 0 };
  await savePinVault(next);
}
