import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeAssistantClient } from '../api/homeassistant';
import type { MediaPlayer } from '../types/music';
import { useMusic } from './useMusic';

const music = vi.hoisted(() => ({
  getMediaPlayers: vi.fn(),
}));

vi.mock('../api/music', () => ({
  getMediaPlayers: (...args: unknown[]) => music.getMediaPlayers(...args),
  parseMediaPlayer: (entity: unknown) => entity,
  play: vi.fn(),
  pause: vi.fn(),
  next: vi.fn(),
  previous: vi.fn(),
  setVolume: vi.fn(),
}));

function player(entityId: string, state: MediaPlayer['state'] = 'idle'): MediaPlayer {
  return { entity_id: entityId, friendly_name: entityId, state };
}

const client = {
  isConnected: true,
  subscribeStateChanges: async () => 1,
  unsubscribe: () => {},
} as unknown as HomeAssistantClient;

const PLAYERS = [
  player('media_player.living_room'),
  player('media_player.kitchen'),
  player('media_player.den'),
];

describe('useMusic default player', () => {
  beforeEach(() => {
    music.getMediaPlayers.mockReset();
    music.getMediaPlayers.mockResolvedValue(PLAYERS);
  });

  it('selects the saved default when that player is still present', async () => {
    const { result, rerender } = renderHook(
      ({ defaultPlayerId }: { defaultPlayerId: string }) => useMusic(() => client, true, defaultPlayerId),
      { initialProps: { defaultPlayerId: '' } },
    );

    await waitFor(() => {
      expect(result.current.selectedPlayerId).toBe('media_player.living_room');
    });

    rerender({ defaultPlayerId: ' media_player.kitchen ' });

    await waitFor(() => {
      expect(result.current.selectedPlayerId).toBe('media_player.kitchen');
    });
    expect(result.current.activePlayer?.entity_id).toBe('media_player.kitchen');
  });

  it('keeps a playing player active while the saved default stays selected', async () => {
    music.getMediaPlayers.mockResolvedValue([
      player('media_player.living_room', 'playing'),
      player('media_player.kitchen', 'idle'),
    ]);

    const { result } = renderHook(() => useMusic(() => client, true, 'media_player.kitchen'));

    await waitFor(() => {
      expect(result.current.selectedPlayerId).toBe('media_player.kitchen');
    });
    expect(result.current.activePlayer?.entity_id).toBe('media_player.living_room');
  });

  it('falls back to the first player when the saved default is missing', async () => {
    const { result } = renderHook(() => useMusic(() => client, true, 'media_player.gone'));

    await waitFor(() => {
      expect(result.current.selectedPlayerId).toBe('media_player.living_room');
    });
    expect(result.current.activePlayer?.entity_id).toBe('media_player.living_room');
  });

  it('remembers a Music view pick for this visit and does not treat it as the saved default', async () => {
    const { result, rerender, unmount } = renderHook(
      ({ defaultPlayerId }: { defaultPlayerId: string }) => useMusic(() => client, true, defaultPlayerId),
      { initialProps: { defaultPlayerId: 'media_player.kitchen' } },
    );

    await waitFor(() => {
      expect(result.current.selectedPlayerId).toBe('media_player.kitchen');
    });

    act(() => {
      result.current.selectPlayer('media_player.den');
    });
    expect(result.current.selectedPlayerId).toBe('media_player.den');
    expect(result.current.activePlayer?.entity_id).toBe('media_player.den');

    rerender({ defaultPlayerId: 'media_player.living_room' });
    expect(result.current.selectedPlayerId).toBe('media_player.den');

    unmount();

    const next = renderHook(() => useMusic(() => client, true, 'media_player.living_room'));
    await waitFor(() => {
      expect(next.result.current.selectedPlayerId).toBe('media_player.living_room');
    });
    next.unmount();
  });
});
