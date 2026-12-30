import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enterOnDeviceMode, exitOnDeviceMode } from './mode';
import { importBlobsFromBackup, isAllowedOnDeviceBlobContentType } from './blobs';
import { idbGetBlob } from './idb';
import {
  importOnDeviceJsonState,
  loadOnDeviceData,
  sanitizeIcsFeedsForImport,
} from './store';
import { refreshIcsFeed, type IcsFeed } from './ics-feeds';

describe('backup import hardening', () => {
  beforeEach(() => {
    localStorage.clear();
    enterOnDeviceMode();
  });

  afterEach(() => {
    exitOnDeviceMode();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('rejects non-image contentType values on blob import', async () => {
    expect(isAllowedOnDeviceBlobContentType('image/jpeg')).toBe(true);
    expect(isAllowedOnDeviceBlobContentType('image/svg+xml')).toBe(false);
    expect(isAllowedOnDeviceBlobContentType('text/html')).toBe(false);
    expect(isAllowedOnDeviceBlobContentType('image/jpeg; charset=utf-8')).toBe(false);
    expect(isAllowedOnDeviceBlobContentType('image/png"); background:url(x')).toBe(false);

    const badId = 'aaaaaaaaaaaaaaaa';
    const goodId = 'bbbbbbbbbbbbbbbb';
    await importBlobsFromBackup([
      {
        id: badId,
        kind: 'background',
        contentType: 'image/svg+xml',
        dataBase64: btoa('<svg></svg>'),
      },
      {
        id: badId,
        kind: 'background',
        contentType: 'text/html',
        dataBase64: btoa('<script>alert(1)</script>'),
      },
      {
        id: goodId,
        kind: 'background',
        contentType: 'image/jpeg',
        dataBase64: btoa('jpeg-bytes'),
      },
    ]);

    expect(await idbGetBlob(badId)).toBeNull();
    const good = await idbGetBlob(goodId);
    expect(good?.contentType).toBe('image/jpeg');
  });

  it('strips invalid ICS feed URLs on JSON import', async () => {
    expect(sanitizeIcsFeedsForImport([
      { id: 'ok', name: 'Family', url: 'https://example.com/cal.ics', color: '#fff' },
      { id: 'bad1', name: 'Evil', url: 'javascript:alert(1)', color: '#000' },
      { id: 'bad2', name: 'File', url: 'file:///tmp/x.ics', color: '#000' },
      { id: 'bad3', name: 'Data', url: 'data:text/calendar,BEGIN', color: '#000' },
    ])).toEqual([
      { id: 'ok', name: 'Family', url: 'https://example.com/cal.ics', color: '#fff' },
    ]);

    await importOnDeviceJsonState({
      'beacon-ics-feeds': [
        { id: 'ok', name: 'Family', url: 'https://example.com/cal.ics', color: '#8b5cf6' },
        { id: 'bad', name: 'Nope', url: 'javascript:alert(1)', color: '#000' },
      ],
    });
    const feeds = await loadOnDeviceData('beacon-ics-feeds', []);
    expect(feeds).toEqual([
      { id: 'ok', name: 'Family', url: 'https://example.com/cal.ics', color: '#8b5cf6' },
    ]);
  });

  it('rejects invalid URLs before fetching in refreshIcsFeed', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const feed: IcsFeed = {
      id: 'evil',
      name: 'Evil',
      url: 'javascript:alert(1)',
      color: '#000',
    };
    await expect(refreshIcsFeed(feed)).rejects.toThrow('invalid_url');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
