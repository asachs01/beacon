/**
 * On-device photo source preferences. Tokens stay in the credential vault.
 */

import { loadOnDeviceData, loadOnDeviceSync, saveOnDeviceData } from '../on-device/store';

export const ON_DEVICE_PHOTO_SETTINGS_KEY = 'beacon-on-device-photo-sources';

export interface OnDevicePhotoSettings {
  google: { connected: boolean; blobIds: string[] };
  onedrive: {
    connected: boolean;
    folderId: string;
    folderName: string;
    blobIds: string[];
    lastRefresh: string | null;
  };
}

export const DEFAULT_ON_DEVICE_PHOTO_SETTINGS: OnDevicePhotoSettings = {
  google: { connected: false, blobIds: [] },
  onedrive: { connected: false, folderId: '', folderName: '', blobIds: [], lastRefresh: null },
};

function ids(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && /^[a-f0-9]{16}$/.test(id)))];
}

export function sanitizeOnDevicePhotoSettings(value: unknown): OnDevicePhotoSettings {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const google = raw.google && typeof raw.google === 'object' ? raw.google as Record<string, unknown> : {};
  const onedrive = raw.onedrive && typeof raw.onedrive === 'object' ? raw.onedrive as Record<string, unknown> : {};
  return {
    google: {
      connected: google.connected === true,
      blobIds: ids(google.blobIds),
    },
    onedrive: {
      connected: onedrive.connected === true,
      folderId: typeof onedrive.folderId === 'string' ? onedrive.folderId.slice(0, 200) : '',
      folderName: typeof onedrive.folderName === 'string' ? onedrive.folderName.slice(0, 200) : '',
      blobIds: ids(onedrive.blobIds),
      lastRefresh: typeof onedrive.lastRefresh === 'string' ? onedrive.lastRefresh : null,
    },
  };
}

export function loadOnDevicePhotoSettingsSync(): OnDevicePhotoSettings {
  return sanitizeOnDevicePhotoSettings(
    loadOnDeviceSync(ON_DEVICE_PHOTO_SETTINGS_KEY, DEFAULT_ON_DEVICE_PHOTO_SETTINGS),
  );
}

export async function loadOnDevicePhotoSettings(): Promise<OnDevicePhotoSettings> {
  return sanitizeOnDevicePhotoSettings(
    await loadOnDeviceData(ON_DEVICE_PHOTO_SETTINGS_KEY, DEFAULT_ON_DEVICE_PHOTO_SETTINGS),
  );
}

export async function saveOnDevicePhotoSettings(next: OnDevicePhotoSettings): Promise<void> {
  await saveOnDeviceData(ON_DEVICE_PHOTO_SETTINGS_KEY, sanitizeOnDevicePhotoSettings(next));
}
