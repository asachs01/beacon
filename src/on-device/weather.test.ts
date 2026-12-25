import { describe, expect, it } from 'vitest';
import { wmoCodeToCondition } from './weather';

describe('wmoCodeToCondition', () => {
  it('maps clear sky by day and night', () => {
    expect(wmoCodeToCondition(0, true)).toBe('sunny');
    expect(wmoCodeToCondition(0, false)).toBe('clear-night');
  });

  it('maps cloudy and fog codes', () => {
    expect(wmoCodeToCondition(3)).toBe('cloudy');
    expect(wmoCodeToCondition(45)).toBe('fog');
  });

  it('maps rain, snow, and thunder', () => {
    expect(wmoCodeToCondition(61)).toBe('rainy');
    expect(wmoCodeToCondition(80)).toBe('pouring');
    expect(wmoCodeToCondition(71)).toBe('snowy');
    expect(wmoCodeToCondition(95)).toBe('lightning');
    expect(wmoCodeToCondition(99)).toBe('lightning-rainy');
  });

  it('falls back for unknown codes', () => {
    expect(wmoCodeToCondition(999)).toBe('exceptional');
  });
});
