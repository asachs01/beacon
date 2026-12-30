import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { enterOnDeviceMode, exitOnDeviceMode } from './mode';
import {
  ON_DEVICE_PIN_LOCK_AFTER,
  ON_DEVICE_PIN_VAULT_KEY,
  clearOnDeviceGuestPin,
  clearOnDeviceMemberPin,
  exportPinVaultForBackup,
  importPinVaultFromBackup,
  isOnDeviceGuestPinSet,
  loadPinVaultSync,
  memberHasOnDevicePin,
  onDeviceGuestPinMatches,
  reconcileMembersAfterPinRestore,
  sanitizeMembersForOnDeviceBackup,
  setOnDeviceGuestPin,
  setOnDeviceMemberPin,
  verifyOnDeviceFamilyPin,
  verifyOnDeviceGesturePin,
} from './pins';
import { hashOnDevicePin, parseOnDevicePinHash, verifyOnDevicePinHash } from './pin-crypto';

describe('on-device pin crypto', () => {
  it('hashes with pbkdf2 and verifies without storing plaintext', async () => {
    const hash = await hashOnDevicePin('2468');
    expect(hash.startsWith('pbkdf2$sha256$')).toBe(true);
    expect(hash.includes('2468')).toBe(false);
    expect(parseOnDevicePinHash(hash)).toBeTruthy();
    expect(await verifyOnDevicePinHash('2468', hash)).toBe(true);
    expect(await verifyOnDevicePinHash('0000', hash)).toBe(false);
    expect(await verifyOnDevicePinHash('2468', 'not-a-hash')).toBe(false);
  });
});

describe('on-device pin vault', () => {
  beforeEach(() => {
    localStorage.clear();
    enterOnDeviceMode();
  });

  afterEach(() => {
    exitOnDeviceMode();
    localStorage.clear();
  });

  it('stores member PINs as hashes and verifies locally', async () => {
    await setOnDeviceMemberPin('kid-1', '1357');
    expect(memberHasOnDevicePin('kid-1')).toBe(true);
    const vault = loadPinVaultSync();
    expect(vault.members['kid-1']).toMatch(/^pbkdf2\$/);
    expect(JSON.stringify(vault)).not.toContain('1357');

    expect(await verifyOnDeviceFamilyPin('1357', 'kid-1')).toEqual({
      status: 'accepted',
      memberId: 'kid-1',
    });
    expect(await verifyOnDeviceFamilyPin('0000', 'kid-1')).toEqual({ status: 'rejected' });

    await clearOnDeviceMemberPin('kid-1');
    expect(memberHasOnDevicePin('kid-1')).toBe(false);
    expect(await verifyOnDeviceFamilyPin('1357', 'kid-1')).toEqual({ status: 'rejected' });
  });

  it('stores guest PIN hashed and matches without consuming attempts', async () => {
    await setOnDeviceGuestPin('9876');
    expect(isOnDeviceGuestPinSet()).toBe(true);
    expect(await onDeviceGuestPinMatches('9876')).toBe(true);
    expect(await onDeviceGuestPinMatches('1111')).toBe(false);
    expect(loadPinVaultSync().attempts.failures).toBe(0);

    const gesture = await verifyOnDeviceGesturePin('9876');
    expect(gesture).toEqual({
      status: 'ok',
      familyAccepted: false,
      guestAccepted: true,
    });

    await clearOnDeviceGuestPin();
    expect(isOnDeviceGuestPinSet()).toBe(false);
  });

  it('locks after repeated failures and fails closed', async () => {
    await setOnDeviceMemberPin('parent', '2468');
    for (let i = 0; i < ON_DEVICE_PIN_LOCK_AFTER - 1; i += 1) {
      expect(await verifyOnDeviceFamilyPin('0000')).toEqual({ status: 'rejected' });
    }
    expect(await verifyOnDeviceFamilyPin('0000')).toEqual({ status: 'locked' });
    expect(await verifyOnDeviceFamilyPin('2468')).toEqual({ status: 'locked' });
  });

  it('backup export includes hashes only and restore clears orphan hasPin', async () => {
    await setOnDeviceMemberPin('a', '2468');
    await setOnDeviceGuestPin('1357');
    const exported = await exportPinVaultForBackup();
    expect(exported.members.a).toMatch(/^pbkdf2\$/);
    expect(exported.guestPinHash).toMatch(/^pbkdf2\$/);
    expect(exported.attempts.failures).toBe(0);

    const sanitized = sanitizeMembersForOnDeviceBackup([
      { id: 'a', name: 'Ada', hasPin: true, pin: '2468' },
      { id: 'b', name: 'Bob', hasPin: true },
    ]) as Array<{ id: string; hasPin?: boolean; pin?: string }>;
    expect(sanitized[0]?.hasPin).toBe(true);
    expect(sanitized[0]?.pin).toBeUndefined();
    expect(sanitized[1]?.hasPin).toBe(false);

    localStorage.clear();
    enterOnDeviceMode();
    await importPinVaultFromBackup(exported);
    const reconciled = await reconcileMembersAfterPinRestore([
      { id: 'a', name: 'Ada', hasPin: true },
      { id: 'b', name: 'Bob', hasPin: true },
    ]) as Array<{ id: string; hasPin?: boolean }>;
    expect(reconciled[0]?.hasPin).toBe(true);
    expect(reconciled[1]?.hasPin).toBe(false);
    expect(await verifyOnDeviceFamilyPin('2468', 'a')).toMatchObject({ status: 'accepted' });
    expect(localStorage.getItem(ON_DEVICE_PIN_VAULT_KEY)).toBeTruthy();
  });
});
