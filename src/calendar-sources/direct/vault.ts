/**
 * Credential vault for direct calendar sign-in.
 *
 * Native: Keychain / Android Keystore via @aparajita/capacitor-secure-storage.
 * iCloud items use whenUnlockedThisDeviceOnly so they do not migrate in
 * encrypted backups. Sync (iCloud Keychain) is off.
 *
 * Tests and SSR inject a memory backend. The web fallback is memory-only
 * and is never used in the Capacitor shell.
 */

import { Capacitor } from '@capacitor/core';

export type DirectSecretKey =
  | 'icloud.email'
  | 'icloud.password'
  | 'google.access'
  | 'google.refresh'
  | 'google.expiry'
  | 'microsoft.access'
  | 'microsoft.refresh'
  | 'microsoft.expiry'
  | 'oauth.pending';

export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

const PREFIX = 'beacon_cal_';

let injected: SecretStore | null = null;
let nativeReady: Promise<SecretStore> | null = null;
const memory = new Map<string, string>();

const memoryStore: SecretStore = {
  async get(key) {
    return memory.has(key) ? memory.get(key)! : null;
  },
  async set(key, value) {
    memory.set(key, value);
  },
  async remove(key) {
    memory.delete(key);
  },
};

export function setSecretStoreForTests(store: SecretStore | null): void {
  injected = store;
  nativeReady = null;
}

export function resetMemorySecretsForTests(): void {
  memory.clear();
}

async function nativeStore(): Promise<SecretStore> {
  const { SecureStorage, KeychainAccess } = await import('@aparajita/capacitor-secure-storage');
  await SecureStorage.setSynchronize(false);
  await SecureStorage.setDefaultKeychainAccess(KeychainAccess.whenUnlockedThisDeviceOnly);
  await SecureStorage.setKeyPrefix(PREFIX);
  return {
    async get(key) {
      const value = await SecureStorage.getItem(key);
      return value ?? null;
    },
    async set(key, value) {
      await SecureStorage.setItem(key, value);
    },
    async remove(key) {
      await SecureStorage.remove(key);
    },
  };
}

async function store(): Promise<SecretStore> {
  if (injected) return injected;
  try {
    if (Capacitor.isNativePlatform()) {
      if (!nativeReady) nativeReady = nativeStore();
      return nativeReady;
    }
  } catch {
    /* tests without Capacitor */
  }
  return memoryStore;
}

export async function vaultGet(key: DirectSecretKey): Promise<string | null> {
  return (await store()).get(key);
}

export async function vaultSet(key: DirectSecretKey, value: string): Promise<void> {
  if (!value) throw new Error('empty_secret');
  await (await store()).set(key, value);
}

export async function vaultRemove(key: DirectSecretKey): Promise<void> {
  await (await store()).remove(key);
}

const PROVIDER_KEYS: Record<'icloud' | 'google' | 'microsoft', DirectSecretKey[]> = {
  icloud: ['icloud.email', 'icloud.password'],
  google: ['google.access', 'google.refresh', 'google.expiry', 'oauth.pending'],
  microsoft: ['microsoft.access', 'microsoft.refresh', 'microsoft.expiry', 'oauth.pending'],
};

export async function vaultClearProvider(provider: 'icloud' | 'google' | 'microsoft'): Promise<void> {
  for (const key of PROVIDER_KEYS[provider]) {
    await vaultRemove(key);
  }
}

export async function vaultHasIcloud(): Promise<boolean> {
  const email = await vaultGet('icloud.email');
  const password = await vaultGet('icloud.password');
  return !!email && !!password;
}
