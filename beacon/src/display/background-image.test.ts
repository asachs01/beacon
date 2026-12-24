import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_STRENGTH_DEFAULT,
  backgroundImageUrl,
  normalizeBackgroundImageSettings,
} from './background-image';

describe('background image settings', () => {
  it('defaults to no picture at 35% strength and no blur', () => {
    // useSettings writes 35 as a literal so the settings reference generator can read it.
    expect(BACKGROUND_STRENGTH_DEFAULT).toBe(35);
    expect(normalizeBackgroundImageSettings({})).toEqual({
      backgroundImage: '',
      backgroundImagePortrait: '',
      backgroundImageStrength: 35,
      backgroundImageBlur: 0,
    });
  });

  it('keeps a stored id and clamps the sliders', () => {
    expect(normalizeBackgroundImageSettings({
      backgroundImage: '0123456789abcdef',
      backgroundImagePortrait: 'fedcba9876543210',
      backgroundImageStrength: 500,
      backgroundImageBlur: -4,
    })).toEqual({
      backgroundImage: '0123456789abcdef',
      backgroundImagePortrait: 'fedcba9876543210',
      backgroundImageStrength: 100,
      backgroundImageBlur: 0,
    });
    expect(normalizeBackgroundImageSettings({ backgroundImageStrength: 2, backgroundImageBlur: 99 }))
      .toMatchObject({ backgroundImageStrength: 10, backgroundImageBlur: 20 });
  });

  it('drops anything that is not a stored image id', () => {
    for (const value of ['https://example.com/x.jpg', '../secret', 'ABCDEF0123456789', 42]) {
      expect(normalizeBackgroundImageSettings({ backgroundImage: value as string }).backgroundImage).toBe('');
      expect(normalizeBackgroundImageSettings({ backgroundImagePortrait: value as string }).backgroundImagePortrait).toBe('');
    }
    expect(backgroundImageUrl('nope')).toBe('');
    expect(backgroundImageUrl('0123456789abcdef')).toContain('/beacon-data/background-image/0123456789abcdef');
  });
});
