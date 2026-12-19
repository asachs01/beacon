import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_SAVE_DELAY_MS, useSettings } from './useSettings';

const store = vi.hoisted(() => {
  let current: Record<string, unknown> | null = {
    musicDefaultPlayer: 'media_player.living_room',
  };
  const puts: Record<string, unknown>[] = [];
  let saveGate: Promise<void> | null = null;
  let saveRelease: (() => void) | null = null;
  let loadGate: Promise<void> | null = null;
  let loadRelease: (() => void) | null = null;

  return {
    puts,
    holdSave() {
      saveGate = new Promise<void>((resolve) => {
        saveRelease = resolve;
      });
    },
    releaseSave() {
      const release = saveRelease;
      saveGate = null;
      saveRelease = null;
      release?.();
    },
    holdLoad() {
      loadGate = new Promise<void>((resolve) => {
        loadRelease = resolve;
      });
    },
    releaseLoad() {
      const release = loadRelease;
      loadGate = null;
      loadRelease = null;
      release?.();
    },
    setCurrent(next: Record<string, unknown> | null) {
      current = next;
    },
    reset() {
      current = { musicDefaultPlayer: 'media_player.living_room' };
      puts.length = 0;
      saveGate = null;
      saveRelease = null;
      loadGate = null;
      loadRelease = null;
    },
    async load() {
      const snapshot = current ? { ...current } : null;
      const gate = loadGate;
      if (gate) await gate;
      return snapshot ? { ...snapshot } : null;
    },
    async save(_key: string, data: Record<string, unknown>) {
      puts.push({ ...data });
      const gate = saveGate;
      if (gate) await gate;
      current = { ...data };
    },
  };
});

vi.mock('../api/beacon-store', () => ({
  loadDataSync: () => ({}),
  loadData: <T,>(_key: string, fallback: T) => Promise.resolve(fallback),
  loadServerData: () => store.load(),
  saveData: (key: string, data: Record<string, unknown>) => store.save(key, data),
}));

async function pump(ms = 0) {
  await act(async () => {
    if (ms > 0) vi.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function untilLoaded(result: { current: { loaded: boolean } }) {
  for (let i = 0; i < 20 && !result.current.loaded; i += 1) {
    await pump(0);
  }
  expect(result.current.loaded).toBe(true);
}

async function visibleAgain() {
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useSettings visibility refresh', () => {
  beforeEach(() => {
    store.reset();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not revert a newer edit when a visibility refresh returns while its save is in flight', async () => {
    const { result } = renderHook(() => useSettings());
    await untilLoaded(result);
    expect(result.current.settings.musicDefaultPlayer).toBe('media_player.living_room');

    store.holdSave();
    act(() => {
      result.current.updateSettings({ musicDefaultPlayer: 'media_player.kitchen' });
    });
    expect(result.current.settings.musicDefaultPlayer).toBe('media_player.kitchen');

    await pump(SETTINGS_SAVE_DELAY_MS);
    expect(store.puts.at(-1)?.musicDefaultPlayer).toBe('media_player.kitchen');

    store.holdLoad();
    await visibleAgain();

    store.releaseSave();
    await pump();

    store.releaseLoad();
    await pump();

    expect(result.current.settings.musicDefaultPlayer).toBe('media_player.kitchen');
    const savedPlayers = store.puts.map((entry) => entry.musicDefaultPlayer);
    const kitchenAt = savedPlayers.lastIndexOf('media_player.kitchen');
    expect(kitchenAt).toBeGreaterThanOrEqual(0);
    expect(savedPlayers.slice(kitchenAt + 1)).not.toContain('media_player.living_room');
  });

  it('defaults photo weather to off and restores an opt-in after remount', async () => {
    const first = renderHook(() => useSettings());
    await untilLoaded(first.result);
    expect(first.result.current.settings.showWeatherOnPhotos).toBe(false);

    act(() => first.result.current.updateSettings({ showWeatherOnPhotos: true }));
    await pump(SETTINGS_SAVE_DELAY_MS);
    first.unmount();

    const { result } = renderHook(() => useSettings());
    await untilLoaded(result);
    expect(result.current.settings.showWeatherOnPhotos).toBe(true);
  });

  it('still applies a visibility refresh when no save is pending', async () => {
    const { result } = renderHook(() => useSettings());
    await untilLoaded(result);

    store.setCurrent({ musicDefaultPlayer: 'media_player.den' });
    await visibleAgain();
    await pump();
    expect(result.current.settings.musicDefaultPlayer).toBe('media_player.den');
  });
});
