import { useCallback, useEffect, useState } from 'react';
import type { CalendarEvent, CalendarInfo } from '../types';
import {
  addIcsFeed,
  feedsToCalendars,
  getCachedIcsEventsSync,
  loadIcsFeeds,
  loadIcsFeedsSync,
  refreshAllIcsFeeds,
  removeIcsFeed,
  updateIcsFeed,
  type IcsFeed,
} from '../on-device/ics-feeds';
import { isOnDeviceMode } from '../on-device/mode';

const REFRESH_INTERVAL = 30 * 60 * 1000;

export function useIcsFeeds(enabled = isOnDeviceMode()) {
  const [feeds, setFeeds] = useState<IcsFeed[]>(() => (enabled ? loadIcsFeedsSync() : []));
  const [events, setEvents] = useState<CalendarEvent[]>(() => (enabled ? getCachedIcsEventsSync() : []));
  const [refreshing, setRefreshing] = useState(false);

  const reload = useCallback(async () => {
    if (!enabled) {
      setFeeds([]);
      setEvents([]);
      return;
    }
    const next = await loadIcsFeeds();
    setFeeds(next);
    const refreshed = await refreshAllIcsFeeds();
    setEvents(refreshed);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void reload();
    const timer = setInterval(() => { void reload(); }, REFRESH_INTERVAL);
    return () => clearInterval(timer);
  }, [enabled, reload]);

  const calendars: CalendarInfo[] = feedsToCalendars(feeds);

  const addFeed = useCallback(async (input: { name: string; url: string; color?: string }) => {
    const feed = await addIcsFeed(input);
    setFeeds(await loadIcsFeeds());
    setRefreshing(true);
    try {
      await refreshAllIcsFeeds();
      setEvents(getCachedIcsEventsSync());
    } finally {
      setRefreshing(false);
    }
    return feed;
  }, []);

  const editFeed = useCallback(async (id: string, patch: Partial<Pick<IcsFeed, 'name' | 'url' | 'color'>>) => {
    await updateIcsFeed(id, patch);
    setFeeds(await loadIcsFeeds());
    setRefreshing(true);
    try {
      await refreshAllIcsFeeds();
      setEvents(getCachedIcsEventsSync());
    } finally {
      setRefreshing(false);
    }
  }, []);

  const deleteFeed = useCallback(async (id: string) => {
    await removeIcsFeed(id);
    setFeeds(await loadIcsFeeds());
    setEvents(getCachedIcsEventsSync());
  }, []);

  return {
    feeds,
    calendars,
    events,
    refreshing,
    refresh: reload,
    addFeed,
    editFeed,
    deleteFeed,
  };
}
