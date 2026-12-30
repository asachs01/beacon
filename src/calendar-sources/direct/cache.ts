/** In-memory remote event cache. Never written to Beacon backups. */

import type { CalendarEvent, CalendarInfo } from '../../types';
import type { DirectProvider } from './ids';

interface CacheEntry {
  calendars: CalendarInfo[];
  events: CalendarEvent[];
}

const caches = new Map<DirectProvider, CacheEntry>();

export function setDirectCache(provider: DirectProvider, entry: CacheEntry): void {
  caches.set(provider, entry);
}

export function getDirectCache(provider: DirectProvider): CacheEntry | null {
  return caches.get(provider) || null;
}

export function clearDirectCache(provider?: DirectProvider): void {
  if (provider) caches.delete(provider);
  else caches.clear();
}
