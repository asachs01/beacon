import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMealieMeals } from './useMealieMeals';

const TOKEN = 'mealie-token-sentinel-do-not-leak';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('useMealieMeals', () => {
  it('does not request the meal plan or write storage when Mealie is not configured', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(String(url));
      return {
        ok: true,
        json: async () => ({ configured: false, ok: false, lastSyncAt: null, mealie_token: TOKEN }),
      };
    }));

    const { result } = renderHook(() => useMealieMeals('2026-12-01', '2026-12-07'));
    await waitFor(() => expect(result.current.status?.configured).toBe(false));

    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((url) => url.includes('/api/mealie/status'))).toBe(true);
    expect(result.current.entries).toEqual([]);
    expect(result.current.unavailable).toBe(false);
    expect(JSON.stringify(result.current)).not.toContain(TOKEN);
    expect(localStorage.getItem('beacon_meal_plans')).toBeNull();
  });

  it('keeps Mealie rows in memory and out of beacon_meal_plans', async () => {
    localStorage.setItem('beacon_meal_plans', JSON.stringify([
      { date: '2026-12-01', meal_type: 'Dinner', name: 'Beacon stew' },
    ]));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/mealie/status')) {
        return {
          ok: true,
          json: async () => ({ configured: true, ok: true, lastSyncAt: '2026-12-01T12:00:00.000Z' }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          configured: true,
          entries: [{
            date: '2026-12-01',
            meal_type: 'Dinner',
            name: 'Mealie tacos',
            mealie_url: 'https://mealie.example/g/home/r/tacos',
            mealie_token: TOKEN,
          }],
        }),
      };
    }));

    const { result } = renderHook(() => useMealieMeals('2026-12-01', '2026-12-07'));
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    expect(result.current.entries[0].name).toBe('Mealie tacos');
    expect(localStorage.getItem('beacon_meal_plans')).toContain('Beacon stew');
    expect(localStorage.getItem('beacon_meal_plans')).not.toContain('Mealie tacos');
    expect(localStorage.getItem('beacon_meal_plans')).not.toContain(TOKEN);
    expect(JSON.stringify(result.current.entries)).not.toContain(TOKEN);
  });

  it('shows Mealie as unavailable when the plan request fails and leaves local storage alone', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/mealie/status')) {
        return {
          ok: true,
          json: async () => ({ configured: true, ok: false, lastSyncAt: null, error: 'Mealie did not respond' }),
        };
      }
      return { ok: false, status: 502, json: async () => ({ error: 'mealie_unavailable' }) };
    }));
    const { result } = renderHook(() => useMealieMeals('2026-12-01', '2026-12-07'));
    await waitFor(() => expect(result.current.unavailable).toBe(true));
    expect(result.current.entries).toEqual([]);
    expect(localStorage.getItem('beacon_meal_plans')).toBeNull();
  });
});
