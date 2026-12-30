import { describe, expect, it } from 'vitest';
import { OPEN_METEO_HOME_URL, roundOpenMeteoCoordinate } from './open-meteo';

describe('Open-Meteo helpers', () => {
  it('rounds coordinates to one decimal place before the forecast request', () => {
    expect(roundOpenMeteoCoordinate(40.71427)).toBe(40.7);
    expect(roundOpenMeteoCoordinate(-74.00597)).toBe(-74);
    expect(roundOpenMeteoCoordinate(45.52345)).toBe(45.5);
    expect(roundOpenMeteoCoordinate(-122.67621)).toBe(-122.7);
  });

  it('keeps the attribution home URL on open-meteo.com', () => {
    expect(OPEN_METEO_HOME_URL).toBe('https://open-meteo.com/');
  });
});
