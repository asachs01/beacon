import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { enterOnDeviceMode, exitOnDeviceMode } from '../on-device/mode';
import { storeOnDeviceBlob } from '../on-device/blobs';
import { backgroundImageUrl, resolveBackgroundImageUrl } from './background-image';

const DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';

describe('resolveBackgroundImageUrl in on-device mode', () => {
  afterEach(() => {
    exitOnDeviceMode();
    localStorage.clear();
  });

  it('resolves IndexedDB ids to data URLs instead of on-device://', async () => {
    enterOnDeviceMode();
    const id = await storeOnDeviceBlob(DATA_URL, 'background');
    expect(backgroundImageUrl(id).startsWith('on-device://')).toBe(true);

    const resolved = await resolveBackgroundImageUrl(id);
    expect(resolved.startsWith('on-device://')).toBe(false);
    expect(resolved.startsWith('data:image/png')).toBe(true);
  });
});
