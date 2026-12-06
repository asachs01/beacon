import { useState, useEffect, useCallback, useRef } from 'react';
import { MediaPlayer } from '../types/music';
import { HomeAssistantClient } from '../api/homeassistant';
import {
  getMediaPlayers,
  parseMediaPlayer,
  play as apiPlay,
  pause as apiPause,
  next as apiNext,
  previous as apiPrevious,
  setVolume as apiSetVolume,
} from '../api/music';

interface UseMusicReturn {
  players: MediaPlayer[];
  activePlayer: MediaPlayer | null;
  play: (entityId?: string) => Promise<void>;
  pause: (entityId?: string) => Promise<void>;
  next: (entityId?: string) => Promise<void>;
  previous: (entityId?: string) => Promise<void>;
  setVolume: (level: number, entityId?: string) => Promise<void>;
  selectedPlayerId: string | null;
  selectPlayer: (entityId: string) => void;
}

function normalizePlayerId(playerId: string | null | undefined): string {
  return (playerId ?? '').trim();
}

export function useMusic(
  getClient: () => HomeAssistantClient | null,
  connected: boolean,
  defaultPlayerId?: string | null,
): UseMusicReturn {
  const [players, setPlayers] = useState<MediaPlayer[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const subscriptionRef = useRef<number | null>(null);
  // A choice in the Music view lasts for this visit only. It does not
  // rewrite Settings → Default Player; the next load uses that saved id.
  const sessionPickRef = useRef(false);
  const normalizedDefault = normalizePlayerId(defaultPlayerId);

  const activePlayer =
    players.find((p) => p.state === 'playing') ||
    players.find((p) => p.entity_id === selectedPlayerId) ||
    players.find((p) => p.entity_id === normalizedDefault) ||
    null;

  useEffect(() => {
    if (players.length === 0) return;
    const available = new Set(players.map((player) => player.entity_id));
    if (sessionPickRef.current && selectedPlayerId && available.has(selectedPlayerId)) return;
    sessionPickRef.current = false;
    const next = normalizedDefault && available.has(normalizedDefault)
      ? normalizedDefault
      : players[0].entity_id;
    if (next !== selectedPlayerId) setSelectedPlayerId(next);
  }, [players, normalizedDefault, selectedPlayerId]);

  // Fetch players and subscribe to state changes (or poll in REST mode)
  useEffect(() => {
    if (!connected) return;
    const client = getClient();
    let cancelled = false;

    async function init() {
      // Initial fetch — works via WS or REST
      const initialPlayers = await getMediaPlayers(client);
      if (!cancelled) {
        setPlayers(initialPlayers);
      }

      // If we have a WS client, subscribe to live state changes
      if (client?.isConnected) {
        const subId = await client.subscribeStateChanges((event: Record<string, unknown>) => {
          const data = event as {
            data?: {
              new_state?: {
                entity_id: string;
                state: string;
                attributes: Record<string, unknown>;
              };
            };
          };
          const newState = data.data?.new_state;
          if (!newState || !newState.entity_id.startsWith('media_player.')) return;

          const parsed = parseMediaPlayer(newState);
          setPlayers((prev) => {
            const exists = prev.some((p) => p.entity_id === newState.entity_id);
            if (exists) {
              return prev.map((p) =>
                p.entity_id === newState.entity_id ? parsed : p,
              );
            }
            return [...prev, parsed];
          });
        });

        if (!cancelled) {
          subscriptionRef.current = subId;
        }
      }
    }

    init().catch(console.error);

    // In REST-only mode, poll every 10s (skip when tab is hidden)
    let pollInterval: ReturnType<typeof setInterval> | null = null;
    if (!client?.isConnected) {
      pollInterval = setInterval(async () => {
        if (document.hidden || cancelled) return;
        try {
          const updated = await getMediaPlayers(null);
          if (!cancelled) setPlayers(updated);
        } catch { /* ignore poll errors */ }
      }, 10_000);
    }

    return () => {
      cancelled = true;
      if (subscriptionRef.current !== null && client) {
        client.unsubscribe(subscriptionRef.current);
        subscriptionRef.current = null;
      }
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [connected, getClient]);

  const resolveEntityId = useCallback(
    (entityId?: string) => entityId || activePlayer?.entity_id || selectedPlayerId,
    [activePlayer, selectedPlayerId],
  );

  const play = useCallback(
    async (entityId?: string) => {
      const client = getClient();
      const id = resolveEntityId(entityId);
      if (!id) return;
      await apiPlay(client, id);
    },
    [getClient, resolveEntityId],
  );

  const pause = useCallback(
    async (entityId?: string) => {
      const client = getClient();
      const id = resolveEntityId(entityId);
      if (!id) return;
      await apiPause(client, id);
    },
    [getClient, resolveEntityId],
  );

  const next = useCallback(
    async (entityId?: string) => {
      const client = getClient();
      const id = resolveEntityId(entityId);
      if (!id) return;
      await apiNext(client, id);
    },
    [getClient, resolveEntityId],
  );

  const previous = useCallback(
    async (entityId?: string) => {
      const client = getClient();
      const id = resolveEntityId(entityId);
      if (!id) return;
      await apiPrevious(client, id);
    },
    [getClient, resolveEntityId],
  );

  const setVolume = useCallback(
    async (level: number, entityId?: string) => {
      const client = getClient();
      const id = resolveEntityId(entityId);
      if (!id) return;
      await apiSetVolume(client, id, level);
    },
    [getClient, resolveEntityId],
  );

  const selectPlayer = useCallback((entityId: string) => {
    sessionPickRef.current = true;
    setSelectedPlayerId(entityId);
  }, []);

  return {
    players,
    activePlayer,
    play,
    pause,
    next,
    previous,
    setVolume,
    selectedPlayerId,
    selectPlayer,
  };
}
