import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSettings } from './useSettings';

describe('mealieSkipDuplicates setting', () => {
  it('defaults to off so existing planners keep showing both meals', async () => {
    const { result } = renderHook(() => useSettings());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.settings.mealieSkipDuplicates).toBe(false);
  });

  it('treats a missing stored key as off and keeps other saved settings', async () => {
    localStorage.setItem('beacon-settings', JSON.stringify({
      familyName: 'Sachs',
      grocyEnabled: true,
    }));

    const { result } = renderHook(() => useSettings());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.settings.mealieSkipDuplicates).toBe(false);
    expect(result.current.settings.familyName).toBe('Sachs');
    expect(result.current.settings.grocyEnabled).toBe(true);
  });

  it('persists the skip-duplicates toggle and restores it on the next load', async () => {
    const first = renderHook(() => useSettings());
    await waitFor(() => expect(first.result.current.loaded).toBe(true));

    act(() => {
      first.result.current.updateSettings({ mealieSkipDuplicates: true });
    });

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('beacon-settings') ?? '{}') as {
        mealieSkipDuplicates?: unknown;
      };
      expect(stored.mealieSkipDuplicates).toBe(true);
    });

    first.unmount();

    const second = renderHook(() => useSettings());
    await waitFor(() => {
      expect(second.result.current.settings.mealieSkipDuplicates).toBe(true);
    });
    second.unmount();
  });
});
