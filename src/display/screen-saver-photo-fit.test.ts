import { describe, expect, it } from 'vitest';
import { normalizeScreenSaverPhotoFit } from './screen-saver-photo-fit';

describe('normalizeScreenSaverPhotoFit', () => {
  it('keeps cover as the default for missing or unknown values', () => {
    expect(normalizeScreenSaverPhotoFit(undefined)).toBe('cover');
    expect(normalizeScreenSaverPhotoFit('')).toBe('cover');
    expect(normalizeScreenSaverPhotoFit('stretch')).toBe('cover');
    expect(normalizeScreenSaverPhotoFit('cover')).toBe('cover');
    expect(normalizeScreenSaverPhotoFit('contain')).toBe('contain');
  });
});
