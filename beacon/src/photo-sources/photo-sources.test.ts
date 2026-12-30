import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import {
  assertGooglePhotoUrl,
  assertMicrosoftPhotoUrl,
  microsoftPhotoRedirectHeaders,
} from '../calendar-sources/direct/hosts';
import { setHttpTransportForTests, type NativeHttpResponse } from '../calendar-sources/direct/http';
import { setOAuthRuntimeForTests } from '../calendar-sources/direct/oauth';
import { resetMemorySecretsForTests, vaultGet, vaultSet } from '../calendar-sources/direct/vault';
import { enterOnDeviceMode, exitOnDeviceMode } from '../on-device/mode';
import { listScreensaverPhotoIds } from '../on-device/blobs';
import { pickGooglePhotos, setPickerClockForTests } from './google-picker';
import { listOneDriveChildren, refreshOneDriveFolder } from './onedrive';
import { loadOnDevicePhotoSettings, sanitizeOnDevicePhotoSettings } from './settings';

function res(partial: Partial<NativeHttpResponse> & { status: number }): NativeHttpResponse {
  return { headers: {}, data: '', url: '', ...partial };
}

function b64(text: string): string {
  return btoa(text);
}

describe('on-device photo hosts', () => {
  it('allows picker and googleusercontent hosts and blocks others', () => {
    expect(assertGooglePhotoUrl('https://photospicker.googleapis.com/v1/sessions').hostname).toBe('photospicker.googleapis.com');
    expect(assertGooglePhotoUrl('https://lh3.googleusercontent.com/p/abc=w2048-h2048').hostname).toBe('lh3.googleusercontent.com');
    expect(() => assertGooglePhotoUrl('https://evil.example/p')).toThrow(/google_photo_host_not_allowed/);
  });

  it('allows Graph and OneDrive download hosts and strips the bearer token after redirect', () => {
    expect(assertMicrosoftPhotoUrl('https://graph.microsoft.com/v1.0/me/drive/root/children').hostname).toBe('graph.microsoft.com');
    expect(assertMicrosoftPhotoUrl('https://public.bn.files.1drv.com/file').hostname).toBe('public.bn.files.1drv.com');
    expect(() => assertMicrosoftPhotoUrl('https://evil.example/file')).toThrow(/microsoft_photo_host_not_allowed/);
    expect(microsoftPhotoRedirectHeaders('https://graph.microsoft.com/v1.0/me', { Authorization: 'Bearer t' })).toEqual({
      Authorization: 'Bearer t',
    });
    expect(microsoftPhotoRedirectHeaders('https://public.bn.files.1drv.com/file', { Authorization: 'Bearer t' })).toEqual({});
  });
});

describe('photo source settings', () => {
  it('drops tokens and unknown blob ids from a backup import', () => {
    const clean = sanitizeOnDevicePhotoSettings({
      google: { connected: true, blobIds: ['abcdabcdabcdabcd', 'nope'], accessToken: 'secret' },
      onedrive: { connected: true, folderId: 'folder', folderName: 'Photos', blobIds: [], refreshToken: 'secret' },
    });
    expect(clean.google.blobIds).toEqual(['abcdabcdabcdabcd']);
    expect(JSON.stringify(clean)).not.toContain('secret');
  });
});

describe('Google Photos Picker and OneDrive folder', () => {
  beforeEach(async () => {
    localStorage.clear();
    enterOnDeviceMode();
    resetMemorySecretsForTests();
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    vi.stubEnv('VITE_GOOGLE_IOS_CLIENT_ID', 'ios-client.apps.googleusercontent.com');
    vi.stubEnv('VITE_MICROSOFT_CLIENT_ID', 'ms-client');
    await vaultSet('google.photos.access', 'photo-token');
    await vaultSet('google.photos.expiry', String(Date.now() + 60_000));
    await vaultSet('microsoft.photos.access', 'drive-token');
    await vaultSet('microsoft.photos.expiry', String(Date.now() + 60_000));
  });

  afterEach(() => {
    setHttpTransportForTests(null);
    setPickerClockForTests(null);
    setOAuthRuntimeForTests(null);
    exitOnDeviceMode();
    localStorage.clear();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('downloads only the images the picker session returns', async () => {
    setPickerClockForTests({
      now: () => Date.now(),
      sleep: async () => undefined,
      open: async () => undefined,
    });
    setHttpTransportForTests(async (req) => {
      if (req.url === 'https://photospicker.googleapis.com/v1/sessions' && req.method === 'POST') {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({
            id: 'sess1',
            pickerUri: 'https://photos.google.com/picker/sess1',
            mediaItemsSet: false,
            pollingConfig: { pollInterval: '1s', timeoutIn: '30s' },
          }),
        });
      }
      if (req.url.endsWith('/sessions/sess1') && req.method === 'GET') {
        return res({ status: 200, url: req.url, data: JSON.stringify({ mediaItemsSet: true }) });
      }
      if (req.url.includes('/mediaItems')) {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({
            mediaItems: [
              { mediaFile: { baseUrl: 'https://lh3.googleusercontent.com/p/one', mimeType: 'image/jpeg' } },
              { mediaFile: { baseUrl: 'https://lh3.googleusercontent.com/p/vid', mimeType: 'video/mp4' } },
            ],
          }),
        });
      }
      if (req.url.startsWith('https://lh3.googleusercontent.com/p/one')) {
        expect(req.responseType).toBe('base64');
        expect(req.headers?.Authorization).toBe('Bearer photo-token');
        return res({ status: 200, url: req.url, data: b64('jpeg-bytes') });
      }
      if (req.method === 'DELETE') return res({ status: 200, url: req.url, data: '' });
      throw new Error(`unexpected ${req.method} ${req.url}`);
    });

    await expect(pickGooglePhotos()).resolves.toBe(1);
    const settings = await loadOnDevicePhotoSettings();
    expect(settings.google.blobIds).toHaveLength(1);
    expect(await listScreensaverPhotoIds()).toEqual(settings.google.blobIds);
  });

  it('lists OneDrive folders and stores images from the chosen folder', async () => {
    setHttpTransportForTests(async (req) => {
      if (req.url.includes('/me/drive/root/children')) {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({
            value: [
              { id: 'fold1', name: 'Family', folder: { childCount: 2 } },
              { id: 'skip', name: 'note.txt', file: { mimeType: 'text/plain' } },
            ],
          }),
        });
      }
      if (req.url.includes('/me/drive/items/fold1/children')) {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({
            value: [{ id: 'img1', name: 'a.jpg', file: { mimeType: 'image/jpeg' } }],
          }),
        });
      }
      if (req.url.includes('/me/drive/items/img1/content')) {
        if (req.url.startsWith('https://graph.microsoft.com/')) {
          return res({
            status: 302,
            url: req.url,
            headers: { location: 'https://public.bn.files.1drv.com/a.jpg' },
          });
        }
      }
      if (req.url === 'https://public.bn.files.1drv.com/a.jpg') {
        expect(req.headers?.Authorization).toBeUndefined();
        expect(req.responseType).toBe('base64');
        return res({ status: 200, url: req.url, data: b64('onedrive-jpeg') });
      }
      throw new Error(`unexpected ${req.method} ${req.url}`);
    });

    const root = await listOneDriveChildren();
    expect(root.map((row) => row.name)).toEqual(['Family', 'note.txt']);
    await expect(refreshOneDriveFolder('fold1', 'Family')).resolves.toBe(1);
    const settings = await loadOnDevicePhotoSettings();
    expect(settings.onedrive.folderName).toBe('Family');
    expect(settings.onedrive.blobIds).toHaveLength(1);
    expect(await vaultGet('microsoft.photos.access')).toBe('drive-token');
  });
});
