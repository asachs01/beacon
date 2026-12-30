import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import {
  assertGooglePhotoUrl,
  assertMicrosoftApiUrl,
  assertMicrosoftGraphUrl,
  assertMicrosoftPhotoUrl,
  microsoftPhotoRedirectHeaders,
} from '../calendar-sources/direct/hosts';
import { setHttpTransportForTests, type NativeHttpResponse } from '../calendar-sources/direct/http';
import { setOAuthRuntimeForTests } from '../calendar-sources/direct/oauth';
import { resetMemorySecretsForTests, vaultGet, vaultSet } from '../calendar-sources/direct/vault';
import { enterOnDeviceMode, exitOnDeviceMode } from '../on-device/mode';
import { listScreensaverPhotoIds } from '../on-device/blobs';
import { pickGooglePhotos, setPickerClockForTests } from './google-picker';
import { MAX_PHOTO_BYTES } from './limits';
import { downloadOneDriveImage, listOneDriveChildren, refreshOneDriveFolder } from './onedrive';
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

  it('allows Graph and real OneDrive download hosts, not arbitrary live.com sites', () => {
    expect(assertMicrosoftPhotoUrl('https://graph.microsoft.com/v1.0/me/drive/root/children').hostname).toBe('graph.microsoft.com');
    expect(assertMicrosoftPhotoUrl('https://public.bn.files.1drv.com/file').hostname).toBe('public.bn.files.1drv.com');
    expect(assertMicrosoftPhotoUrl('https://contoso.sharepoint.com/sites/x/_layouts/download.aspx').hostname).toBe('contoso.sharepoint.com');
    expect(assertMicrosoftPhotoUrl('https://storage.live.com/items/abc').hostname).toBe('storage.live.com');
    expect(assertMicrosoftPhotoUrl('https://onedrive.live.com/download').hostname).toBe('onedrive.live.com');
    expect(assertMicrosoftPhotoUrl('https://my.microsoftpersonalcontent.com/x').hostname).toBe('my.microsoftpersonalcontent.com');
    expect(() => assertMicrosoftPhotoUrl('https://outlook.live.com/mail')).toThrow(/microsoft_photo_host_not_allowed/);
    expect(() => assertMicrosoftPhotoUrl('https://evil.live.com/file')).toThrow(/microsoft_photo_host_not_allowed/);
    expect(() => assertMicrosoftPhotoUrl('https://evil.example/file')).toThrow(/microsoft_photo_host_not_allowed/);
    expect(microsoftPhotoRedirectHeaders('https://graph.microsoft.com/v1.0/me', { Authorization: 'Bearer t' })).toEqual({
      Authorization: 'Bearer t',
    });
    expect(microsoftPhotoRedirectHeaders('https://public.bn.files.1drv.com/file', { Authorization: 'Bearer t' })).toEqual({});
  });

  it('keeps bearer-authenticated Graph JSON on graph.microsoft.com only', () => {
    expect(assertMicrosoftGraphUrl('https://graph.microsoft.com/v1.0/me/drive/root/children').hostname).toBe('graph.microsoft.com');
    expect(assertMicrosoftApiUrl('https://graph.microsoft.com/v1.0/me/drive/root/children').hostname).toBe('graph.microsoft.com');
    expect(() => assertMicrosoftGraphUrl('https://login.microsoftonline.com/common/oauth2/v2.0/token')).toThrow(/microsoft_host_not_allowed/);
    expect(() => assertMicrosoftGraphUrl('https://contoso.sharepoint.com/sites/x')).toThrow(/microsoft_host_not_allowed/);
    expect(() => assertMicrosoftGraphUrl('https://public.bn.files.1drv.com/file')).toThrow(/microsoft_host_not_allowed/);
    expect(() => assertMicrosoftGraphUrl('https://storage.live.com/items/abc')).toThrow(/microsoft_host_not_allowed/);
    expect(() => assertMicrosoftApiUrl('https://contoso.sharepoint.com/sites/x')).toThrow(/microsoft_host_not_allowed/);
    expect(() => assertMicrosoftApiUrl('https://public.bn.files.1drv.com/file')).toThrow(/microsoft_host_not_allowed/);
    expect(() => assertMicrosoftApiUrl('https://storage.live.com/items/abc')).toThrow(/microsoft_host_not_allowed/);
  });
});

describe('photo source settings', () => {
  it('drops tokens and unknown blob ids from local settings sanitizing', () => {
    const clean = sanitizeOnDevicePhotoSettings({
      google: { connected: true, blobIds: ['abcdabcdabcdabcd', 'nope'], accessToken: 'secret' },
      onedrive: { connected: true, folderId: 'folder', folderName: 'Photos', blobIds: [], refreshToken: 'secret' },
    });
    expect(clean.google.blobIds).toEqual(['abcdabcdabcdabcd']);
    expect(JSON.stringify(clean)).not.toContain('secret');
  });

  it('keeps cloud photo connection state out of Beacon JSON backups', async () => {
    const { exportOnDeviceJsonState, importOnDeviceJsonState, ON_DEVICE_BACKUP_EXCLUDED_KEYS } = await import('../on-device/store');
    const { saveOnDevicePhotoSettings, loadOnDevicePhotoSettings, DEFAULT_ON_DEVICE_PHOTO_SETTINGS } = await import('./settings');
    expect(ON_DEVICE_BACKUP_EXCLUDED_KEYS).toContain('beacon-on-device-photo-sources');
    await saveOnDevicePhotoSettings({
      google: { connected: true, blobIds: ['abcdabcdabcdabcd'] },
      onedrive: {
        connected: true,
        folderId: 'folder-xyz',
        folderName: 'Family Photos',
        blobIds: ['abcdabcdabcdabcd'],
        lastRefresh: '2026-12-30T00:00:00.000Z',
      },
    });
    const snap = await exportOnDeviceJsonState();
    const json = JSON.stringify(snap);
    expect(snap['beacon-on-device-photo-sources']).toBeUndefined();
    expect(json).not.toContain('folder-xyz');
    expect(json).not.toContain('Family Photos');
    expect(json).not.toContain('abcdabcdabcdabcd');

    await importOnDeviceJsonState({
      'beacon-on-device-photo-sources': {
        google: { connected: true, blobIds: ['ffffffffffffffff'] },
        onedrive: { connected: true, folderId: 'leaked', folderName: 'Leaked', blobIds: [], lastRefresh: null },
      },
    });
    expect(await loadOnDevicePhotoSettings()).toEqual({
      google: { connected: true, blobIds: ['abcdabcdabcdabcd'] },
      onedrive: {
        connected: true,
        folderId: 'folder-xyz',
        folderName: 'Family Photos',
        blobIds: ['abcdabcdabcdabcd'],
        lastRefresh: '2026-12-30T00:00:00.000Z',
      },
    });
    expect(DEFAULT_ON_DEVICE_PHOTO_SETTINGS.google.connected).toBe(false);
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
        expect(req.url).toContain('=w2048-h2048');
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

  it('retries a smaller Google rendition when the first response is over the size cap', async () => {
    setPickerClockForTests({
      now: () => Date.now(),
      sleep: async () => undefined,
      open: async () => undefined,
    });
    const huge = 'x'.repeat(MAX_PHOTO_BYTES + 1);
    setHttpTransportForTests(async (req) => {
      if (req.url.endsWith('/sessions') && req.method === 'POST') {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({
            id: 'sess2',
            pickerUri: 'https://photos.google.com/picker/sess2',
            mediaItemsSet: true,
          }),
        });
      }
      if (req.url.includes('/mediaItems')) {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({
            mediaItems: [
              { mediaFile: { baseUrl: 'https://lh3.googleusercontent.com/p/big', mimeType: 'image/jpeg' } },
            ],
          }),
        });
      }
      if (req.url.includes('=w2048-h2048')) {
        return res({ status: 200, url: req.url, data: b64(huge) });
      }
      if (req.url.includes('=w1280-h1280')) {
        return res({ status: 200, url: req.url, data: b64('small-enough') });
      }
      if (req.method === 'DELETE') return res({ status: 200, url: req.url, data: '' });
      throw new Error(`unexpected ${req.method} ${req.url}`);
    });

    await expect(pickGooglePhotos()).resolves.toBe(1);
  });

  it('lists OneDrive folders and stores images from the chosen folder', async () => {
    setHttpTransportForTests(async (req) => {
      if (req.url.includes('/me/drive/root/children')) {
        expect(req.url).toContain('graph.microsoft.com');
        expect(req.headers?.Authorization).toBe('Bearer drive-token');
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({
            value: [
              { id: 'fold1', name: 'Family', folder: { childCount: 2 } },
              { id: 'skip', name: 'note.txt', file: { mimeType: 'text/plain' }, size: 12 },
            ],
          }),
        });
      }
      if (req.url.includes('/me/drive/items/fold1/children')) {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({
            value: [{ id: 'img1', name: 'a.jpg', file: { mimeType: 'image/jpeg' }, size: 1200 }],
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

  it('rejects a Graph nextLink that leaves graph.microsoft.com before sending the bearer token', async () => {
    setHttpTransportForTests(async (req) => {
      expect(req.url).toContain('graph.microsoft.com');
      return res({
        status: 200,
        url: req.url,
        data: JSON.stringify({
          value: [],
          '@odata.nextLink': 'https://contoso.sharepoint.com/_api/spoof',
        }),
      });
    });
    await expect(listOneDriveChildren()).rejects.toThrow(/microsoft_host_not_allowed/);
  });

  it('does not follow a Graph JSON redirect onto SharePoint with the bearer token', async () => {
    const hops: Array<{ url: string; auth?: string }> = [];
    setHttpTransportForTests(async (req) => {
      hops.push({ url: req.url, auth: req.headers?.Authorization });
      if (req.url.startsWith('https://graph.microsoft.com/')) {
        return res({
          status: 302,
          url: req.url,
          headers: { location: 'https://contoso.sharepoint.com/_api/spoof' },
        });
      }
      throw new Error(`token leaked to ${req.url}`);
    });
    await expect(listOneDriveChildren()).rejects.toThrow(/microsoft_host_not_allowed/);
    expect(hops).toHaveLength(1);
    expect(hops[0]?.url).toContain('graph.microsoft.com');
    expect(hops[0]?.auth).toBe('Bearer drive-token');
  });

  it('rejects a Graph nextLink that points at the Microsoft login host', async () => {
    setHttpTransportForTests(async (req) => {
      expect(req.url).toContain('graph.microsoft.com');
      return res({
        status: 200,
        url: req.url,
        data: JSON.stringify({
          value: [],
          '@odata.nextLink': 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        }),
      });
    });
    await expect(listOneDriveChildren()).rejects.toThrow(/microsoft_host_not_allowed/);
  });

  it('uses a Graph thumbnail when metadata says the original is over the size cap', async () => {
    const calls: string[] = [];
    setHttpTransportForTests(async (req) => {
      calls.push(req.url);
      if (req.url.includes('/thumbnails/0/c2048x2048/content')) {
        return res({
          status: 302,
          url: req.url,
          headers: { location: 'https://public.bn.files.1drv.com/thumb.jpg' },
        });
      }
      if (req.url === 'https://public.bn.files.1drv.com/thumb.jpg') {
        expect(req.headers?.Authorization).toBeUndefined();
        return res({ status: 200, url: req.url, data: b64('thumb-bytes') });
      }
      throw new Error(`unexpected ${req.method} ${req.url}`);
    });

    const bytes = await downloadOneDriveImage({ id: 'huge1', size: MAX_PHOTO_BYTES + 50_000 }, 'drive-token');
    expect(bytes).not.toBeNull();
    expect(calls.some((url) => url.includes('/content') && !url.includes('thumbnails'))).toBe(false);
    expect(calls.some((url) => url.includes('/thumbnails/0/c2048x2048/content'))).toBe(true);
  });
});
