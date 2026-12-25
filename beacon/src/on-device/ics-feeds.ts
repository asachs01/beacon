import type { CalendarEvent, CalendarInfo } from '../types';
import { fetchText } from './http';
import { parseIcs } from './ics-parser';
import { isValidIcsFeedUrl } from './ics-url';
import { loadOnDeviceData, loadOnDeviceSync, saveOnDeviceData } from './store';

export const ICS_FEEDS_KEY = 'beacon-ics-feeds';
export const ICS_CACHE_KEY = 'beacon-ics-cache';

export interface IcsFeed {
  id: string;
  name: string;
  url: string;
  color: string;
}

interface IcsCacheEntry {
  feedId: string;
  fetchedAt: string;
  events: CalendarEvent[];
}

interface IcsCacheStore {
  entries: IcsCacheEntry[];
}

const DEFAULT_COLORS = ['#8b5cf6', '#f97316', '#14b8a6', '#3b82f6', '#ef4444', '#10b981'];

function newId(): string {
  return `ics-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadIcsFeedsSync(): IcsFeed[] {
  return loadOnDeviceSync<IcsFeed[]>(ICS_FEEDS_KEY, []);
}

export async function loadIcsFeeds(): Promise<IcsFeed[]> {
  return loadOnDeviceData<IcsFeed[]>(ICS_FEEDS_KEY, []);
}

export async function saveIcsFeeds(feeds: IcsFeed[]): Promise<void> {
  await saveOnDeviceData(ICS_FEEDS_KEY, feeds);
}

export async function addIcsFeed(input: { name: string; url: string; color?: string }): Promise<IcsFeed> {
  const url = input.url.trim();
  if (!isValidIcsFeedUrl(url)) {
    throw new Error('invalid_url');
  }
  const feeds = await loadIcsFeeds();
  const feed: IcsFeed = {
    id: newId(),
    name: input.name.trim() || 'Calendar',
    url,
    color: input.color || DEFAULT_COLORS[feeds.length % DEFAULT_COLORS.length],
  };
  feeds.push(feed);
  await saveIcsFeeds(feeds);
  return feed;
}

export async function updateIcsFeed(
  id: string,
  patch: Partial<Pick<IcsFeed, 'name' | 'url' | 'color'>>,
): Promise<IcsFeed | null> {
  const feeds = await loadIcsFeeds();
  const idx = feeds.findIndex((f) => f.id === id);
  if (idx === -1) return null;
  if (patch.url !== undefined) {
    const url = patch.url.trim();
    if (!isValidIcsFeedUrl(url)) throw new Error('invalid_url');
    feeds[idx] = { ...feeds[idx], url };
  }
  if (patch.name !== undefined) {
    feeds[idx] = { ...feeds[idx], name: patch.name.trim() || feeds[idx].name };
  }
  if (patch.color !== undefined) {
    feeds[idx] = { ...feeds[idx], color: patch.color };
  }
  await saveIcsFeeds(feeds);
  return feeds[idx];
}

export async function removeIcsFeed(id: string): Promise<void> {
  const feeds = (await loadIcsFeeds()).filter((f) => f.id !== id);
  await saveIcsFeeds(feeds);
  const cache = await loadOnDeviceData<IcsCacheStore>(ICS_CACHE_KEY, { entries: [] });
  cache.entries = cache.entries.filter((e) => e.feedId !== id);
  await saveOnDeviceData(ICS_CACHE_KEY, cache);
}

export function feedsToCalendars(feeds: IcsFeed[]): CalendarInfo[] {
  return feeds.map((f) => ({ id: f.id, name: f.name, color: f.color }));
}

async function readCache(): Promise<IcsCacheStore> {
  return loadOnDeviceData<IcsCacheStore>(ICS_CACHE_KEY, { entries: [] });
}

export async function getCachedIcsEvents(): Promise<CalendarEvent[]> {
  const cache = await readCache();
  return cache.entries.flatMap((e) => e.events);
}

export function getCachedIcsEventsSync(): CalendarEvent[] {
  const cache = loadOnDeviceSync<IcsCacheStore>(ICS_CACHE_KEY, { entries: [] });
  return cache.entries.flatMap((e) => e.events);
}

/** Fetch one feed, parse, and update the cache entry. */
export async function refreshIcsFeed(feed: IcsFeed, range?: { start?: Date; end?: Date }): Promise<CalendarEvent[]> {
  const text = await fetchText(feed.url);
  const events = parseIcs(text, {
    calendarId: feed.id,
    calendarName: feed.name,
    color: feed.color,
    rangeStart: range?.start,
    rangeEnd: range?.end,
  }).map((ev) => ({ ...ev, hasStableId: true }));

  const cache = await readCache();
  const next: IcsCacheEntry = {
    feedId: feed.id,
    fetchedAt: new Date().toISOString(),
    events,
  };
  const idx = cache.entries.findIndex((e) => e.feedId === feed.id);
  if (idx === -1) cache.entries.push(next);
  else cache.entries[idx] = next;
  await saveOnDeviceData(ICS_CACHE_KEY, cache);
  return events;
}

/** Refresh every configured feed. Failures for one feed do not block others. */
export async function refreshAllIcsFeeds(range?: { start?: Date; end?: Date }): Promise<CalendarEvent[]> {
  const feeds = await loadIcsFeeds();
  await Promise.all(feeds.map(async (feed) => {
    try {
      await refreshIcsFeed(feed, range);
    } catch {
      /* keep previous cache for this feed */
    }
  }));
  return getCachedIcsEvents();
}
