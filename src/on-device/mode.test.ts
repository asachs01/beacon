import { afterEach, describe, expect, it } from 'vitest';
import { enterOnDeviceMode, exitOnDeviceMode, isOnDeviceMode, ON_DEVICE_FLAG } from './mode';

describe('on-device mode flag', () => {
  afterEach(() => {
    exitOnDeviceMode();
  });

  it('starts off and toggles via enter/exit', () => {
    expect(isOnDeviceMode()).toBe(false);
    enterOnDeviceMode();
    expect(isOnDeviceMode()).toBe(true);
    expect(localStorage.getItem(ON_DEVICE_FLAG)).toBe('1');
    exitOnDeviceMode();
    expect(isOnDeviceMode()).toBe(false);
  });
});
