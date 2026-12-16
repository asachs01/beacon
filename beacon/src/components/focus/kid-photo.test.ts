import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAddonBaseUrl } from '../../api/addon-connection';
import {
  installDeviceSessionFetch,
  resetDeviceSessionFetchForTests,
  setDeviceSessionToken,
} from '../../api/device-session';
import { kidPhotoImageUrl, storeKidPhoto } from './kid-photo';

const ADDON = 'http://homeassistant.local:3000';
const PHOTO_ID = 'abcdabcdabcdabcd';
const DATA_URL = 'data:image/jpeg;base64,aaaa';
const INGRESS = '/api/hassio_ingress/abc/';

describe('kid photos on the paired server', () => {
  const startUrl = window.location.href;

  afterEach(() => {
    setDeviceSessionToken(null);
    setAddonBaseUrl(null);
    resetDeviceSessionFetchForTests();
    vi.unstubAllGlobals();
    delete window.__BEACON_CONFIG__;
    window.history.pushState({}, '', startUrl);
  });

  it('posts a photo to this origin on the web', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: PHOTO_ID }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(storeKidPhoto(DATA_URL)).resolves.toBe(PHOTO_ID);

    expect(fetchMock).toHaveBeenCalledWith('/beacon-data/kid-photo', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ contentType: 'image/jpeg', data: 'aaaa' }),
    }));
  });

  it('keeps the ingress prefix in front of the upload', async () => {
    window.__BEACON_CONFIG__ = { family_name: 'Adams' };
    window.history.pushState({}, '', INGRESS);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: PHOTO_ID }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(storeKidPhoto(DATA_URL)).resolves.toBe(PHOTO_ID);

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/hassio_ingress/abc/beacon-data/kid-photo',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('posts to the paired server instead of the Capacitor origin', async () => {
    setAddonBaseUrl(ADDON);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: PHOTO_ID }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(storeKidPhoto(DATA_URL)).resolves.toBe(PHOTO_ID);

    expect(fetchMock).toHaveBeenCalledWith(`${ADDON}/beacon-data/kid-photo`, expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ contentType: 'image/jpeg', data: 'aaaa' }),
    }));
    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain('localhost');
  });

  it('sends the device session to the paired server and not to another host', async () => {
    setAddonBaseUrl(ADDON);
    setDeviceSessionToken('native-token');
    const seen: Array<{ url: string; authorization: string | null }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url: typeof input === 'string' ? input : input.toString(),
        authorization: headers.get('Authorization'),
      });
      return new Response(JSON.stringify({ id: PHOTO_ID }), { status: 201 });
    }));
    installDeviceSessionFetch();

    await expect(storeKidPhoto(DATA_URL)).resolves.toBe(PHOTO_ID);

    expect(seen).toEqual([{
      url: `${ADDON}/beacon-data/kid-photo`,
      authorization: 'Bearer native-token',
    }]);
  });

  it('keeps the data URL when the paired server rejects the upload', async () => {
    setAddonBaseUrl(ADDON);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 500 })));
    await expect(storeKidPhoto(DATA_URL)).resolves.toBe(DATA_URL);

    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('offline');
    }));
    await expect(storeKidPhoto(DATA_URL)).resolves.toBe(DATA_URL);
    await expect(storeKidPhoto('not-a-photo')).resolves.toBe('not-a-photo');
  });

  it('loads a stored id from the paired server with the session query', () => {
    setAddonBaseUrl(ADDON);
    setDeviceSessionToken('native-token');

    expect(kidPhotoImageUrl(PHOTO_ID))
      .toBe(`${ADDON}/beacon-data/kid-photo/${PHOTO_ID}?session=native-token`);
    expect(kidPhotoImageUrl(`/beacon-data/kid-photo/${PHOTO_ID}`))
      .toBe(`${ADDON}/beacon-data/kid-photo/${PHOTO_ID}?session=native-token`);
    expect(kidPhotoImageUrl(DATA_URL)).toBe(DATA_URL);
    expect(kidPhotoImageUrl('https://example.test/pixel.png')).toBeUndefined();
    expect(kidPhotoImageUrl('javascript:alert(1)')).toBeUndefined();
  });

  it('leaves a web image on this origin and prefixes ingress', () => {
    expect(kidPhotoImageUrl(PHOTO_ID)).toBe(`/beacon-data/kid-photo/${PHOTO_ID}`);
    expect(kidPhotoImageUrl(DATA_URL)).toBe(DATA_URL);

    window.__BEACON_CONFIG__ = { family_name: 'Adams' };
    window.history.pushState({}, '', INGRESS);
    expect(kidPhotoImageUrl(PHOTO_ID))
      .toBe(`/api/hassio_ingress/abc/beacon-data/kid-photo/${PHOTO_ID}`);
    expect(kidPhotoImageUrl(DATA_URL)).toBe(DATA_URL);
  });

  it('prefers the paired server over the webview path when both are set', () => {
    setAddonBaseUrl(`${ADDON}/`);
    setDeviceSessionToken('native-token');
    window.__BEACON_CONFIG__ = { family_name: 'Adams' };
    window.history.pushState({}, '', INGRESS);

    expect(kidPhotoImageUrl(PHOTO_ID))
      .toBe(`${ADDON}/beacon-data/kid-photo/${PHOTO_ID}?session=native-token`);
  });
});
