import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { attachPhotoClient, browseMediaFolders, getPhotos } from './photos';
import { callBeaconAction, hasToken } from './ha-rest';
import { getIngressBasePath, isAddOn } from '../utils/ha-env';

vi.mock('./ha-rest', () => ({
  callBeaconAction: vi.fn(),
  hasToken: vi.fn(),
}));

vi.mock('../utils/ha-env', () => ({
  isAddOn: vi.fn(),
  getIngressBasePath: vi.fn(),
}));

vi.mock('../config', () => ({
  getConfig: () => ({ photo_directory: '/media/beacon/photos', ha_url: 'http://ha.local:8123/' }),
}));

const mockAction = vi.mocked(callBeaconAction);
const mockHasToken = vi.mocked(hasToken);
const mockIsAddOn = vi.mocked(isAddOn);
const mockBase = vi.mocked(getIngressBasePath);

describe('getPhotos with Beacon\'s server (add-on, Docker, paired devices)', () => {
  beforeEach(() => {
    mockAction.mockReset();
    mockHasToken.mockReturnValue(true);
    mockIsAddOn.mockReturnValue(true);
    mockBase.mockReturnValue('/api/hassio_ingress/abc');
    attachPhotoClient(null);
  });

  it('never calls the non-existent REST browse_media route (#174)', async () => {
    const fetchSpy = vi.fn(async () => ({ ok: false, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchSpy);
    mockAction.mockResolvedValue({ children: [], photos: [] });

    await getPhotos(['local']);

    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes('/api/media_source/'))).toBe(false);
    vi.unstubAllGlobals();
  });

  it('asks the server to browse and resolve the configured folder as a media-source id', async () => {
    mockAction.mockResolvedValue({
      children: [],
      photos: [{ url: '/media/local/beacon/photos/a.jpg?authSig=s1', caption: 'a', via: 'home-assistant' }],
    });

    const photos = await getPhotos(['local']);

    expect(mockAction).toHaveBeenCalledWith('/beacon-action/media-photos', {
      media_content_id: 'media-source://media_source/local/beacon/photos',
      resolve: true,
    });
    // Through ingress the signed URL is already on Home Assistant's origin.
    expect(photos).toEqual([
      { url: '/media/local/beacon/photos/a.jpg?authSig=s1', caption: 'a', source: 'local' },
    ]);
  });

  it('prefixes the Beacon base path for photos served through Beacon', async () => {
    mockAction.mockResolvedValue({
      photos: [{ url: '/beacon-api/ha-media/media/local/a.jpg?authSig=s', caption: 'a', via: 'beacon' }],
    });

    const photos = await getPhotos(['local'], '/media/Pictures');

    expect(mockAction.mock.calls[0][1]).toEqual({
      media_content_id: 'media-source://media_source/local/Pictures',
      resolve: true,
    });
    expect(photos[0].url).toBe('/api/hassio_ingress/abc/beacon-api/ha-media/media/local/a.jpg?authSig=s');
  });

  it('passes other media-source ids through unchanged (Immich, NAS shares)', async () => {
    const folder = 'media-source://immich/user/album-1';
    mockAction.mockResolvedValue({ photos: [] });

    await getPhotos(['local'], folder);

    expect(mockAction.mock.calls[0][1]).toEqual({ media_content_id: folder, resolve: true });
  });

  it('browses the media root for ha_media', async () => {
    mockAction.mockResolvedValue({ photos: [] });

    await getPhotos(['ha_media']);

    expect(mockAction.mock.calls[0][1]).toEqual({ media_content_id: '', resolve: true });
  });

  it('returns no photos, without throwing, when the server call fails', async () => {
    mockAction.mockRejectedValue(new Error('502'));

    await expect(getPhotos(['local'])).resolves.toEqual([]);
  });

  it('lists folders for the Settings picker without resolving photos', async () => {
    mockAction.mockResolvedValue({
      children: [{ media_content_id: 'media-source://media_source/local/Pictures', title: 'Pictures', media_content_type: 'directory' }],
      photos: [],
    });

    const folders = await browseMediaFolders(null);

    expect(mockAction).toHaveBeenCalledWith('/beacon-action/media-photos', { media_content_id: '', resolve: false });
    expect(folders[0].title).toBe('Pictures');
  });

  it('lets the Settings picker report a failure', async () => {
    mockAction.mockRejectedValue(new Error('502'));

    await expect(browseMediaFolders('media-source://media_source/local')).rejects.toThrow();
  });
});

describe('getPhotos with a browser-held token (dev server, native built-in dashboard)', () => {
  beforeEach(() => {
    mockAction.mockReset();
    mockIsAddOn.mockReturnValue(false);
    mockBase.mockReturnValue('');
  });

  afterEach(() => attachPhotoClient(null));

  it('returns no photos when there is no way to authenticate', async () => {
    mockHasToken.mockReturnValue(false);

    expect(await getPhotos(['local'])).toEqual([]);
    expect(mockAction).not.toHaveBeenCalled();
  });

  it('uses the app websocket for browse and resolve and prefixes the HA URL', async () => {
    mockHasToken.mockReturnValue(true);
    const client = {
      isConnected: true,
      browseMedia: vi.fn(async () => ({
        children: [
          { media_content_id: 'id-ok', title: 'ok', media_content_type: 'image/jpeg' },
          { media_content_id: 'id-bad', title: 'bad', media_content_type: 'image/png' },
          { media_content_id: 'id-video', title: 'clip', media_content_type: 'video/mp4' },
        ],
      })),
      resolveMedia: vi.fn(async (id: string) => {
        if (id === 'id-bad') throw new Error('resolve_media_failed');
        return { url: '/media/local/beacon/photos/ok.jpg?authSig=x', mime_type: 'image/jpeg' };
      }),
    };
    attachPhotoClient(client);

    const photos = await getPhotos(['local']);

    expect(client.browseMedia).toHaveBeenCalledWith('media-source://media_source/local/beacon/photos');
    expect(client.resolveMedia).toHaveBeenCalledTimes(2);
    expect(photos).toEqual([
      { url: 'http://ha.local:8123/media/local/beacon/photos/ok.jpg?authSig=x', caption: 'ok', source: 'local' },
    ]);
  });

  it('merges cached Google Photos with the other sources', async () => {
    mockHasToken.mockReturnValue(false);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      expect(url).toBe('/beacon-api/google-photos/photos');
      return {
        ok: true,
        json: async () => ({
          photos: [{ url: '/beacon-api/google-photos/file/abc/one.jpg?v=1', caption: 'Picnic' }],
        }),
      };
    }));

    const photos = await getPhotos(['local', 'google_photos']);

    expect(photos).toEqual([
      { url: '/beacon-api/google-photos/file/abc/one.jpg?v=1', caption: 'Picnic', source: 'google_photos' },
    ]);
    vi.unstubAllGlobals();
  });
});
