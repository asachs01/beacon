import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { enterOnDeviceMode, exitOnDeviceMode } from '../../on-device/mode';
import { storeOnDeviceBlob } from '../../on-device/blobs';
import { isDisplayableImageUrl, useResolvedKidPhotoUrl } from './useResolvedKidPhotoUrl';
import { kidPhotoImageUrl } from './kid-photo';

const DATA_URL = 'data:image/jpeg;base64,/9j/4AAQ';

describe('useResolvedKidPhotoUrl', () => {
  afterEach(() => {
    exitOnDeviceMode();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('never returns an on-device:// URL for <img src>', async () => {
    enterOnDeviceMode();
    const id = await storeOnDeviceBlob(DATA_URL, 'kid-photo');
    expect(kidPhotoImageUrl(id)?.startsWith('on-device://')).toBe(true);

    const { result } = renderHook(() => useResolvedKidPhotoUrl(id));
    await waitFor(() => {
      expect(result.current).toBeTruthy();
    });
    expect(isDisplayableImageUrl(result.current)).toBe(true);
    expect(result.current?.startsWith('on-device://')).toBe(false);
    expect(result.current?.startsWith('data:image/jpeg')).toBe(true);
  });

  it('passes through data URLs immediately', () => {
    const { result } = renderHook(() => useResolvedKidPhotoUrl(DATA_URL));
    expect(result.current).toBe(DATA_URL);
  });
});

describe('isDisplayableImageUrl', () => {
  it('rejects unresolved on-device schemes', () => {
    expect(isDisplayableImageUrl('on-device://kid-photo/abcdabcdabcdabcd')).toBe(false);
    expect(isDisplayableImageUrl('on-device://background/abcdabcdabcdabcd')).toBe(false);
    expect(isDisplayableImageUrl(DATA_URL)).toBe(true);
    expect(isDisplayableImageUrl('/beacon-data/kid-photo/abcdabcdabcdabcd')).toBe(true);
  });
});
