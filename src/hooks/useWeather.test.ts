import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { haFetch } from '../api/ha-rest';
import { useWeather } from './useWeather';

vi.mock('../config', () => ({ getConfig: () => ({ weather_entity: 'weather.home' }) }));
vi.mock('../api/ha-rest', () => ({ hasToken: () => true, haFetch: vi.fn() }));

it('clears a missing REST temperature without treating a real zero as unavailable', async () => {
  vi.mocked(haFetch)
    .mockResolvedValueOnce({ state: 'snowy', attributes: { temperature: 0, temperature_unit: '°C' } })
    .mockResolvedValueOnce({ state: 'snowy', attributes: {} });
  const client = () => null;
  const { result } = renderHook(() => useWeather(client));
  await waitFor(() => expect(result.current.weather?.temperature).toBe(0));
  await act(() => result.current.refresh());
  expect(result.current.weather).toBeNull();
  expect(haFetch).toHaveBeenCalledTimes(2);
});
