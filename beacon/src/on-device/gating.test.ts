import { describe, expect, it } from 'vitest';
import {
  isOnDeviceSettingsSectionHidden,
  onDeviceHiddenTabs,
  showConnectionBanners,
  showHaSurfaces,
} from './gating';

describe('on-device gating', () => {
  it('hides music in on-device mode and keeps other hidden tabs', () => {
    expect(onDeviceHiddenTabs(false, ['photos'])).toEqual(['photos']);
    expect(onDeviceHiddenTabs(true, ['photos'])).toEqual(expect.arrayContaining(['photos', 'music']));
    expect(onDeviceHiddenTabs(true, [])).toContain('music');
  });

  it('hides voice and devices settings sections only in on-device mode', () => {
    expect(isOnDeviceSettingsSectionHidden(false, 'voice')).toBe(false);
    expect(isOnDeviceSettingsSectionHidden(true, 'voice')).toBe(true);
    expect(isOnDeviceSettingsSectionHidden(true, 'devices')).toBe(true);
    expect(isOnDeviceSettingsSectionHidden(true, 'family')).toBe(false);
  });

  it('hides HA surfaces only in on-device mode (demo keeps Intercom/voice/Music)', () => {
    expect(showHaSurfaces(false, false)).toBe(true);
    expect(showHaSurfaces(true, false)).toBe(false);
    expect(showHaSurfaces(false, true)).toBe(true);
    expect(showHaSurfaces(true, true)).toBe(false);
  });

  it('hides Connecting and the unpaired badge in demo, matching main', () => {
    expect(showConnectionBanners(false, false)).toBe(true);
    expect(showConnectionBanners(false, true)).toBe(false);
    expect(showConnectionBanners(true, false)).toBe(false);
    expect(showConnectionBanners(true, true)).toBe(false);
  });
});
