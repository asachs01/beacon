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

/** Fetch and parse one feed without touching the shared cache. */
export async function fetchAndParseIcsFeed(
  feed: IcsFeed,
  range?: { start?: Date; end?: Date },
): Promise<CalendarEvent[]> {
  if (!isValidIcsFeedUrl(feed.url)) {
    throw new Error('invalid_url');
  }
  const text = await fetchText(feed.url);
  return parseIcs(text, {
    calendarId: feed.id,
    calendarName: feed.name,
    color: feed.color,
    rangeStart: range?.start,
    rangeEnd: range?.end,
  }).map((ev) => ({ ...ev, hasStableId: true }));
}

/** Fetch one feed, parse, and update that feed's cache entry. */
export async function refreshIcsFeed(feed: IcsFeed, range?: { start?: Date; end?: Date }): Promise<CalendarEvent[]> {
  const events = await fetchAndParseIcsFeed(feed, range);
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

/**
 * Refresh every configured feed. Fetches in parallel, then merges into the
 * cache in a single write so concurrent updates cannot clobber siblings.
 */
export async function refreshAllIcsFeeds(range?: { start?: Date; end?: Date }): Promise<CalendarEvent[]> {
  const feeds = await loadIcsFeeds();
  const previous = await readCache();
  const previousById = new Map(previous.entries.map((e) => [e.feedId, e]));

  const fetched = await Promise.all(feeds.map(async (feed) => {
    try {
      const events = await fetchAndParseIcsFeed(feed, range);
      return { feedId: feed.id, events, ok: true as const };
    } catch {
      return { feedId: feed.id, events: null, ok: false as const };
    }
  }));

  const nextEntries: IcsCacheEntry[] = [];
  const seen = new Set<string>();
  for (const result of fetched) {
    seen.add(result.feedId);
    if (result.ok && result.events) {
      nextEntries.push({
        feedId: result.feedId,
        fetchedAt: new Date().toISOString(),
        events: result.events,
      });
    } else {
      const prior = previousById.get(result.feedId);
      if (prior) nextEntries.push(prior);
    }
  }
  // Keep orphaned cache only for feeds that still exist (already handled above).
  void seen;

  await saveOnDeviceData(ICS_CACHE_KEY, { entries: nextEntries });
  return nextEntries.flatMap((e) => e.events);
}
