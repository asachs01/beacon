import type { ForecastDay, WeatherData } from '../types';
import { fetchJson } from './http';
import { roundOpenMeteoCoordinate } from './open-meteo';
import { loadOnDeviceData, loadOnDeviceSync, saveOnDeviceData } from './store';

export const WEATHER_LOCATION_KEY = 'beacon-on-device-weather-location';
export const WEATHER_CACHE_KEY = 'beacon-on-device-weather-cache';

export interface OnDeviceWeatherLocation {
  name: string;
  latitude: number;
  longitude: number;
}

export interface OnDeviceWeatherCache {
  fetchedAt: string;
  weather: WeatherData;
  forecast: ForecastDay[];
}

/**
 * Map WMO weather interpretation codes (Open-Meteo) to Home Assistant-style
 * condition strings Beacon already icons/labels.
 * https://open-meteo.com/en/docs#weathervariables
 */
export function wmoCodeToCondition(code: number, isDay = true): string {
  if (code === 0) return isDay ? 'sunny' : 'clear-night';
  if (code === 1 || code === 2) return 'partlycloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code === 51 || code === 53 || code === 55 || code === 56 || code === 57) return 'rainy';
  if (code === 61 || code === 63 || code === 65 || code === 66 || code === 67) return 'rainy';
  if (code === 80 || code === 81 || code === 82) return 'pouring';
  if (code === 71 || code === 73 || code === 75 || code === 77) return 'snowy';
  if (code === 85 || code === 86) return 'snowy-rainy';
  if (code === 95) return 'lightning';
  if (code === 96 || code === 99) return 'lightning-rainy';
  return 'exceptional';
}

export async function searchWeatherLocations(query: string): Promise<OnDeviceWeatherLocation[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`;
  const data = await fetchJson<{
    results?: Array<{ name?: string; admin1?: string; country?: string; latitude?: number; longitude?: number }>;
  }>(url);
  const rows = Array.isArray(data.results) ? data.results : [];
  return rows.flatMap((row) => {
    if (typeof row.latitude !== 'number' || typeof row.longitude !== 'number' || !row.name) return [];
    const parts = [row.name, row.admin1, row.country].filter(Boolean);
    return [{
      name: parts.join(', '),
      latitude: row.latitude,
      longitude: row.longitude,
    }];
  });
}

export function loadWeatherLocationSync(): OnDeviceWeatherLocation | null {
  return loadOnDeviceSync<OnDeviceWeatherLocation | null>(WEATHER_LOCATION_KEY, null);
}

export async function loadWeatherLocation(): Promise<OnDeviceWeatherLocation | null> {
  return loadOnDeviceData<OnDeviceWeatherLocation | null>(WEATHER_LOCATION_KEY, null);
}

/** Dispatched after the on-device weather location is saved or cleared. */
export const WEATHER_LOCATION_CHANGED_EVENT = 'beacon-on-device-weather-location';

export async function saveWeatherLocation(location: OnDeviceWeatherLocation | null): Promise<void> {
  await saveOnDeviceData(WEATHER_LOCATION_KEY, location);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WEATHER_LOCATION_CHANGED_EVENT));
  }
}

export function loadWeatherCacheSync(): OnDeviceWeatherCache | null {
  return loadOnDeviceSync<OnDeviceWeatherCache | null>(WEATHER_CACHE_KEY, null);
}

export async function loadWeatherCache(): Promise<OnDeviceWeatherCache | null> {
  return loadOnDeviceData<OnDeviceWeatherCache | null>(WEATHER_CACHE_KEY, null);
}

interface OpenMeteoForecast {
  current?: {
    temperature_2m?: number;
    relative_humidity_2m?: number;
    weather_code?: number;
    wind_speed_10m?: number;
    is_day?: number;
  };
  current_units?: {
    temperature_2m?: string;
    wind_speed_10m?: string;
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
  };
}

export async function fetchOpenMeteoWeather(
  location: OnDeviceWeatherLocation,
): Promise<OnDeviceWeatherCache> {
  const latitude = roundOpenMeteoCoordinate(location.latitude);
  const longitude = roundOpenMeteoCoordinate(location.longitude);
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    timezone: 'auto',
    forecast_days: '7',
  });
  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  const data = await fetchJson<OpenMeteoForecast>(url);
  const current = data.current || {};
  const isDay = current.is_day !== 0;
  const unitRaw = data.current_units?.temperature_2m || '°C';
  const temperatureUnit = unitRaw.includes('F') ? '°F' : '°C';
  const condition = wmoCodeToCondition(Number(current.weather_code ?? 0), isDay);

  const weather: WeatherData = {
    temperature: Number(current.temperature_2m ?? 0),
    temperatureUnit,
    condition,
    humidity: typeof current.relative_humidity_2m === 'number' ? current.relative_humidity_2m : undefined,
    windSpeed: typeof current.wind_speed_10m === 'number' ? current.wind_speed_10m : undefined,
    forecast: [],
  };

  const daily = data.daily;
  const forecast: ForecastDay[] = [];
  if (daily?.time) {
    for (let i = 0; i < daily.time.length; i++) {
      forecast.push({
        date: daily.time[i].slice(0, 10),
        condition: wmoCodeToCondition(Number(daily.weather_code?.[i] ?? 0), true),
        tempHigh: Number(daily.temperature_2m_max?.[i] ?? 0),
        tempLow: Number(daily.temperature_2m_min?.[i] ?? 0),
      });
    }
  }
  weather.forecast = forecast;

  const cache: OnDeviceWeatherCache = {
    fetchedAt: new Date().toISOString(),
    weather,
    forecast,
  };
  await saveOnDeviceData(WEATHER_CACHE_KEY, cache);
  return cache;
}
