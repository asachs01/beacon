import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchOpenMeteoWeather, wmoCodeToCondition } from './weather';

const fetchJson = vi.fn();

vi.mock('./http', () => ({
  fetchJson: (...args: unknown[]) => fetchJson(...args),
  fetchText: vi.fn(),
}));

vi.mock('./store', () => ({
  loadOnDeviceData: vi.fn(async (_key: string, fallback: unknown) => fallback),
  loadOnDeviceSync: vi.fn((_key: string, fallback: unknown) => fallback),
  saveOnDeviceData: vi.fn(async () => undefined),
}));

afterEach(() => {
  fetchJson.mockReset();
});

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

describe('fetchOpenMeteoWeather', () => {
  it('sends coordinates rounded to one decimal place', async () => {
    fetchJson.mockResolvedValue({
      current: {
        temperature_2m: 20,
        weather_code: 0,
        is_day: 1,
      },
      current_units: { temperature_2m: '°C' },
      daily: { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [] },
    });
    await fetchOpenMeteoWeather({
      name: 'New York',
      latitude: 40.71427,
      longitude: -74.00597,
    });
    expect(fetchJson).toHaveBeenCalledTimes(1);
    const url = String(fetchJson.mock.calls[0][0]);
    expect(url).toContain('latitude=40.7');
    expect(url).toContain('longitude=-74');
    expect(url).not.toContain('40.71427');
    expect(url).not.toContain('-74.00597');
  });
});
