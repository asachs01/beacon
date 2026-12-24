import { useState, useEffect, useCallback } from 'react';
import { HomeAssistantClient } from '../api/homeassistant';
import { WeatherData } from '../types';
import { getConfig } from '../config';
import { haFetch, hasToken } from '../api/ha-rest';
import { DEMO_WEATHER } from '../demo/fixtures';
import { isDemoMode } from '../demo/mode';

const REFRESH_INTERVAL = 10 * 60 * 1000; // 10 minutes

export function useWeather(getClient: () => HomeAssistantClient | null) {
  const demo = isDemoMode();
  const [weather, setWeather] = useState<WeatherData | null>(demo ? DEMO_WEATHER : null);
  const [error, setError] = useState<string | null>(null);

  const fetchWeather = useCallback(async () => {
    if (demo) return;
    const client = getClient();
    const configEntity = getConfig().weather_entity;

    // Try WebSocket client first
    if (client?.isConnected) {
      try {
        const data = await client.getWeather(configEntity);
        setWeather(data);
        setError(null);
        return;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch weather');
      }
    }

    // Fall back to REST API (proxy mode)
    if (hasToken()) {
      try {
        // Try the configured entity first, then auto-discover
        let entity = null;

        if (configEntity) {
          try {
            entity = await haFetch(`/api/states/${configEntity}`) as {
              entity_id: string;
              state: string;
              attributes: Record<string, unknown>;
            };
          } catch { /* entity doesn't exist, try discovery */ }
        }

        // Auto-discover first weather entity if configured one doesn't exist
        if (!entity) {
          const states = await haFetch('/api/states') as Array<{
            entity_id: string;
            state: string;
            attributes: Record<string, unknown>;
          }>;
          entity = states.find(s => s.entity_id.startsWith('weather.'));
        }

        if (entity && typeof entity.attributes.temperature === 'number') {
          const attrs = entity.attributes;
          setWeather({
            temperature: entity.attributes.temperature,
            temperatureUnit: (attrs.temperature_unit as string) ?? '°F',
            condition: entity.state,
            humidity: attrs.humidity as number | undefined,
            windSpeed: attrs.wind_speed as number | undefined,
            forecast: [], // forecast requires a separate service call
          });
          setError(null);
        } else {
          setWeather(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch weather');
      }
    }
  }, [demo, getClient]);

  useEffect(() => {
    fetchWeather();
    const interval = setInterval(fetchWeather, REFRESH_INTERVAL);
    return () => clearInterval(interval);
  }, [fetchWeather]);

  return { weather, error, refresh: fetchWeather };
}
