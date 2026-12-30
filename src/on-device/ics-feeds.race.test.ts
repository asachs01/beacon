import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enterOnDeviceMode, exitOnDeviceMode } from './mode';
import {
  getCachedIcsEvents,
  ICS_CACHE_KEY,
  refreshAllIcsFeeds,
  saveIcsFeeds,
} from './ics-feeds';
import { loadOnDeviceData, saveOnDeviceData } from './store';

const FEED_A = {
  id: 'feed-a',
  name: 'A',
  url: 'https://example.com/a.ics',
  color: '#111111',
};
const FEED_B = {
  id: 'feed-b',
  name: 'B',
  url: 'https://example.com/b.ics',
  color: '#222222',
};

const ICS_A = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:a-1
DTSTART;VALUE=DATE:20260601
DTEND;VALUE=DATE:20260602
SUMMARY:Event A
END:VEVENT
END:VCALENDAR`;

const ICS_B = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:b-1
DTSTART;VALUE=DATE:20260610
DTEND;VALUE=DATE:20260611
SUMMARY:Event B
END:VEVENT
END:VCALENDAR`;

describe('refreshAllIcsFeeds cache merge', () => {
  beforeEach(() => {
    localStorage.clear();
    enterOnDeviceMode();
  });

  afterEach(() => {
    exitOnDeviceMode();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('preserves all sibling feeds when refreshing concurrently', async () => {
    await saveIcsFeeds([FEED_A, FEED_B]);
    // Seed a prior cache entry so a failed sibling would still be recoverable.
    await saveOnDeviceData(ICS_CACHE_KEY, {
      entries: [{
        feedId: FEED_B.id,
        fetchedAt: '2020-01-01T00:00:00.000Z',
        events: [{
          id: 'old-b',
          title: 'Old B',
          start: '2026-01-01',
          end: '2026-01-02',
          allDay: true,
          calendarId: FEED_B.id,
          calendarName: FEED_B.name,
          color: FEED_B.color,
        }],
      }],
    });

    let releaseA: (() => void) | undefined;
    const holdA = new Promise<void>((resolve) => { releaseA = resolve; });

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/a.ics')) {
        await holdA;
        return new Response(ICS_A, { status: 200 });
      }
      if (url.includes('/b.ics')) {
        // B finishes first; previously this could overwrite the cache alone.
        return new Response(ICS_B, { status: 200 });
      }
      return new Response('missing', { status: 404 });
    }));

    const pending = refreshAllIcsFeeds({
      start: new Date('2026-01-01'),
      end: new Date('2026-12-31'),
    });
    // Let B's fetch complete while A is still held.
    await Promise.resolve();
    await Promise.resolve();
    releaseA?.();
    const events = await pending;

    const titles = events.map((e) => e.title).sort();
    expect(titles).toEqual(['Event A', 'Event B']);

    const cache = await loadOnDeviceData<{ entries: Array<{ feedId: string; events: unknown[] }> }>(
      ICS_CACHE_KEY,
      { entries: [] },
    );
    expect(cache.entries.map((e) => e.feedId).sort()).toEqual(['feed-a', 'feed-b']);
    expect(cache.entries.every((e) => e.events.length === 1)).toBe(true);
    expect(await getCachedIcsEvents()).toHaveLength(2);
  });
});
