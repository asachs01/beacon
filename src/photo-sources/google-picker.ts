/**
 * Google Photos Picker. The user selects photos in the Google Photos app;
 * Beacon downloads those items and stores them on the device.
 */

import { Browser } from '@capacitor/browser';
import { getValidAccessToken } from '../calendar-sources/direct/oauth';
import { assertGooglePhotoUrl, parseHttpsUrl } from '../calendar-sources/direct/hosts';
import { requestAllowlisted, requestAllowlistedBytes } from '../calendar-sources/direct/http';
import { addScreensaverPhotoBytes, listScreensaverPhotoIds, removeScreensaverPhoto } from '../on-device/blobs';
import { isImageMime, MAX_ON_DEVICE_PHOTOS, MAX_PHOTO_BYTES } from './limits';
import { loadOnDevicePhotoSettings, saveOnDevicePhotoSettings } from './settings';

const PICKER = 'https://photospicker.googleapis.com/v1';
const PICKER_HOST = 'photospicker.googleapis.com';
/** Try a wall-display size first, then a smaller frame if that still exceeds the cap. */
const GOOGLE_RENDITIONS = ['w2048-h2048', 'w1280-h1280', 'w1024-h1024'] as const;

/** Picker API JSON with the bearer token — photospicker only, not googleusercontent CDNs. */
function assertGooglePickerApiUrl(url: string): URL {
  const parsed = parseHttpsUrl(url);
  const host = parsed.hostname.toLowerCase();
  if (host === PICKER_HOST) return parsed;
  // Token refresh / discovery never lands here; keep oauth hosts out of picker JSON.
  throw new Error('google_picker_host_not_allowed');
}

export interface PickerClock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  open: (url: string) => Promise<void>;
}

const defaultClock: PickerClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  open: async (url) => {
    await Browser.open({ url, presentationStyle: 'popover' });
  },
};

let clock: PickerClock = defaultClock;

export function setPickerClockForTests(next: PickerClock | null): void {
  clock = next ?? defaultClock;
}

function parseDurationMs(value: unknown, fallback: number): number {
  if (typeof value !== 'string') return fallback;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value.trim());
  if (!match) return fallback;
  return Math.max(500, Math.round(Number(match[1]) * 1000));
}

async function pickerJson(url: string, method: string, token: string, body?: string): Promise<Record<string, unknown>> {
  const res = await requestAllowlisted(
    {
      url,
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      data: body,
    },
    assertGooglePickerApiUrl,
  );
  if (res.status === 401 || res.status === 403) throw new Error('oauth_reconnect_required');
  if (res.status < 200 || res.status >= 300) throw new Error('google_photos_picker_failed');
  if (!res.data) return {};
  try {
    return JSON.parse(res.data) as Record<string, unknown>;
  } catch {
    throw new Error('google_photos_picker_failed');
  }
}

async function downloadGoogleRendition(baseUrl: string, token: string): Promise<ArrayBuffer | null> {
  for (const size of GOOGLE_RENDITIONS) {
    const file = await requestAllowlistedBytes(
      { url: `${baseUrl}=${size}`, method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      assertGooglePhotoUrl,
    );
    if (file.status < 200 || file.status >= 300) continue;
    if (file.bytes.byteLength === 0) continue;
    if (file.bytes.byteLength > MAX_PHOTO_BYTES) continue;
    return file.bytes;
  }
  return null;
}

async function replaceGoogleBlobs(nextIds: string[]): Promise<void> {
  const settings = await loadOnDevicePhotoSettings();
  for (const id of settings.google.blobIds) {
    if (!nextIds.includes(id)) await removeScreensaverPhoto(id);
  }
  await saveOnDevicePhotoSettings({
    ...settings,
    google: { connected: true, blobIds: nextIds },
  });
}

export async function pickGooglePhotos(): Promise<number> {
  const token = await getValidAccessToken('google-photos');
  const created = await pickerJson(`${PICKER}/sessions`, 'POST', token, '{}');
  const sessionId = typeof created.id === 'string' ? created.id : '';
  const pickerUri = typeof created.pickerUri === 'string' ? created.pickerUri : '';
  if (!sessionId || !pickerUri) throw new Error('google_photos_picker_failed');

  const polling = created.pollingConfig && typeof created.pollingConfig === 'object'
    ? created.pollingConfig as Record<string, unknown>
    : {};
  let interval = parseDurationMs(polling.pollInterval, 2000);
  const timeout = parseDurationMs(polling.timeoutIn, 5 * 60 * 1000);
  const deadline = clock.now() + timeout;

  try {
    await clock.open(pickerUri);
    let ready = created.mediaItemsSet === true;
    while (!ready) {
      if (clock.now() >= deadline) throw new Error('google_photos_picker_timeout');
      await clock.sleep(interval);
      const session = await pickerJson(`${PICKER}/sessions/${encodeURIComponent(sessionId)}`, 'GET', token);
      const nextPoll = session.pollingConfig && typeof session.pollingConfig === 'object'
        ? session.pollingConfig as Record<string, unknown>
        : {};
      interval = parseDurationMs(nextPoll.pollInterval, interval);
      ready = session.mediaItemsSet === true;
    }

    const items: Array<{ baseUrl: string; mimeType: string }> = [];
    let pageToken = '';
    do {
      const query = new URLSearchParams({ sessionId, pageSize: '100' });
      if (pageToken) query.set('pageToken', pageToken);
      const page = await pickerJson(`${PICKER}/mediaItems?${query.toString()}`, 'GET', token);
      const rows = Array.isArray(page.mediaItems) ? page.mediaItems : [];
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const mediaFile = (row as { mediaFile?: Record<string, unknown> }).mediaFile;
        if (!mediaFile) continue;
        const baseUrl = typeof mediaFile.baseUrl === 'string' ? mediaFile.baseUrl : '';
        const mimeType = typeof mediaFile.mimeType === 'string' ? mediaFile.mimeType : '';
        if (baseUrl && isImageMime(mimeType)) items.push({ baseUrl, mimeType });
      }
      pageToken = typeof page.nextPageToken === 'string' ? page.nextPageToken : '';
    } while (pageToken && items.length < MAX_ON_DEVICE_PHOTOS);

    const existing = await listScreensaverPhotoIds();
    const settings = await loadOnDevicePhotoSettings();
    const kept = existing.filter((id) => !settings.google.blobIds.includes(id)).length;
    const room = Math.max(0, MAX_ON_DEVICE_PHOTOS - kept);
    const downloaded: string[] = [];
    for (const item of items.slice(0, room)) {
      const bytes = await downloadGoogleRendition(item.baseUrl, token);
      if (!bytes) continue;
      downloaded.push(await addScreensaverPhotoBytes(bytes, item.mimeType));
    }
    await replaceGoogleBlobs(downloaded);
    return downloaded.length;
  } finally {
    try {
      await pickerJson(`${PICKER}/sessions/${encodeURIComponent(sessionId)}`, 'DELETE', token);
    } catch {
      /* session cleanup is best-effort */
    }
    try {
      await Browser.close();
    } catch {
      /* already closed */
    }
  }
}

export async function clearGooglePhotoBlobs(): Promise<void> {
  const settings = await loadOnDevicePhotoSettings();
  for (const id of settings.google.blobIds) await removeScreensaverPhoto(id);
  await saveOnDevicePhotoSettings({
    ...settings,
    google: { connected: false, blobIds: [] },
  });
}
