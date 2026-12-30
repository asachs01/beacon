import { useState, useEffect, useCallback } from 'react';
import { ForecastDay } from '../types';
import { callHaService, haFetch, hasToken } from '../api/ha-rest';
import { getConfig } from '../config';
import { getDemoForecast } from '../demo/shift';
import { isDemoMode } from '../demo/mode';
import { isOnDeviceMode } from '../on-device/mode';
import {
  fetchOpenMeteoWeather,
  loadWeatherCacheSync,
  loadWeatherLocation,
  WEATHER_LOCATION_CHANGED_EVENT,
} from '../on-device/weather';

const REFRESH_INTERVAL = 30 * 60 * 1000; // 30 minutes

/**
 * Fetches a 7-day daily weather forecast from Home Assistant,
 * or Open-Meteo when running in on-device standalone mode.
 */
export function useWeatherForecast(): ForecastDay[] {
  const demo = isDemoMode();
  const onDevice = isOnDeviceMode();
  const cached = onDevice ? loadWeatherCacheSync() : null;
  const [forecast, setForecast] = useState<ForecastDay[]>(
    demo ? getDemoForecast() : cached?.forecast ?? [],
  );

  const fetchForecast = useCallback(async () => {
    if (demo) return;
    if (onDevice) {
      try {
        const location = await loadWeatherLocation();
        if (!location) {
          setForecast([]);
          return;
        }
        const result = await fetchOpenMeteoWeather(location);
        setForecast(result.forecast);
      } catch {
        const fallback = loadWeatherCacheSync();
        if (fallback?.forecast) setForecast(fallback.forecast);
      }
      return;
    }
    if (!hasToken()) return;

    try {
      // Resolve weather entity — try configured, then auto-discover
      const configEntity = getConfig().weather_entity;
      let entityId = '';

      if (configEntity) {
        try {
          await haFetch(`/api/states/${configEntity}`);
          entityId = configEntity;
        } catch { /* doesn't exist, fall through */ }
      }

      if (!entityId) {
        const states = (await haFetch('/api/states')) as Array<{ entity_id: string }>;
        const found = states.find((s) => s.entity_id.startsWith('weather.'));
        if (!found) return;
        entityId = found.entity_id;
      }

      const result = (await callHaService(
        'weather',
        'get_forecasts',
        { entity_id: entityId, type: 'daily' },
        true,
      )) as Record<string, unknown>;

      // Response shape: { service_response: { "weather.xxx": { forecast: [...] } } }
      // or in add-on proxy mode the wrapper may already unwrap service_response
      const outer =
        (result as { service_response?: Record<string, unknown> })
          .service_response ?? result;
      const entityData = outer[entityId] as
        | { forecast?: Array<Record<string, unknown>> }
        | undefined;
      const raw = entityData?.forecast ?? [];

      const days: ForecastDay[] = raw.map((f) => ({
        date: (f.datetime as string).slice(0, 10), // "2026-03-29"
        condition: (f.condition as string) ?? 'sunny',
        tempHigh: (f.temperature as number) ?? 0,
        tempLow: (f.templow as number) ?? 0,
      }));

      setForecast(days);
    } catch {
      // Silently ignore — weather is supplementary
    }
  }, [demo, onDevice]);

  useEffect(() => {
    fetchForecast();
    const interval = setInterval(fetchForecast, REFRESH_INTERVAL);
    const onLocationChange = () => { void fetchForecast(); };
    window.addEventListener(WEATHER_LOCATION_CHANGED_EVENT, onLocationChange);
    return () => {
      clearInterval(interval);
      window.removeEventListener(WEATHER_LOCATION_CHANGED_EVENT, onLocationChange);
    };
  }, [fetchForecast]);

  return forecast;
}
