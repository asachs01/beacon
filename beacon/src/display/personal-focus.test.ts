import { describe, expect, it } from 'vitest';
import { normalizePersonalFocusIdleMinutes } from './personal-focus';

describe('personal focus idle minutes (#422)', () => {
  it('defaults invalid values to 2 and caps at 60', () => {
    expect(normalizePersonalFocusIdleMinutes(undefined)).toBe(2);
    expect(normalizePersonalFocusIdleMinutes(-1)).toBe(2);
    expect(normalizePersonalFocusIdleMinutes(0)).toBe(0);
    expect(normalizePersonalFocusIdleMinutes(3.7)).toBe(4);
    expect(normalizePersonalFocusIdleMinutes(100)).toBe(60);
  });
});
