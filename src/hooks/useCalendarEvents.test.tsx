import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCalendarEvents } from './useCalendarEvents';

const CALENDARS = [{ entity_id: 'calendar.family', name: 'Family' }];
const START = '2027-01-02T00:00:00.000Z';
const END = '2027-01-03T00:00:00.000Z';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

describe('useCalendarEvents failure logging', () => {
  const fetchMock = vi.fn();
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function fetchCalendars() {
    const { result } = renderHook(() => useCalendarEvents(true));
    let calendars: unknown;
    await act(async () => { calendars = await result.current.fetchCalendars(); });
    return calendars;
  }

  it('warns instead of erroring when the calendar request gets no response (#405)', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    expect(await fetchCalendars()).toEqual([]);

    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      'Failed to fetch calendars:',
      expect.objectContaining({ message: 'Failed to fetch' }),
    );
  });

  it('warns when the response body is cut off', async () => {
    const response = json(CALENDARS);
    vi.spyOn(response, 'text').mockRejectedValue(new TypeError('network error'));
    fetchMock.mockResolvedValue(response);

    expect(await fetchCalendars()).toEqual([]);

    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('logs nothing when Beacon reports no Home Assistant', async () => {
    fetchMock.mockResolvedValue(json({ error: 'none', code: 'ha_not_configured' }, 503));

    expect(await fetchCalendars()).toEqual([]);

    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['an HTTP error', () => json({ error: 'boom' }, 500)],
    ['a rejected token', () => json({ message: 'Unauthorized' }, 401)],
    ['a body that is not JSON', () => new Response('<html>', { status: 200 })],
    ['JSON of the wrong shape', () => json({ not: 'a list' })],
  ])('still reports %s as an error', async (_name, respond) => {
    fetchMock.mockImplementation(async () => respond());

    expect(await fetchCalendars()).toEqual([]);

    expect(errorSpy).toHaveBeenCalledWith('Failed to fetch calendars:', expect.any(Error));
  });

  it.each([
    ['warns when', 'gets no response', () => Promise.reject(new TypeError('Failed to fetch')), 0, 1],
    ['errors when', 'fails on the server', () => Promise.resolve(json({}, 500)), 1, 0],
  ])('%s an event request %s', async (_level, _name, respond, errors, warnings) => {
    fetchMock.mockImplementation((url: string) => (
      url.endsWith('/api/calendars') ? Promise.resolve(json(CALENDARS)) : respond()
    ));
    const { result } = renderHook(() => useCalendarEvents(true));

    await act(async () => { await result.current.fetchEvents(START, END); });

    expect(errorSpy).toHaveBeenCalledTimes(errors);
    expect(warnSpy).toHaveBeenCalledTimes(warnings);
    expect(result.current.loading).toBe(false);
  });
});

describe('useCalendarEvents unreachable flag', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stays false after a single HaUnreachableError', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useCalendarEvents(true));

    await act(async () => { await result.current.fetchCalendars(); });

    expect(result.current.unreachable).toBe(false);
  });

  it('sets unreachable after two consecutive HaUnreachableError failures', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useCalendarEvents(true));

    await act(async () => { await result.current.fetchCalendars(); });
    expect(result.current.unreachable).toBe(false);

    await act(async () => { await result.current.fetchCalendars(); });
    expect(result.current.unreachable).toBe(true);
  });

  it('clears unreachable on the next successful fetch', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(json(CALENDARS));
    const { result } = renderHook(() => useCalendarEvents(true));

    await act(async () => { await result.current.fetchCalendars(); });
    await act(async () => { await result.current.fetchCalendars(); });
    expect(result.current.unreachable).toBe(true);

    await act(async () => { await result.current.fetchCalendars(); });
    expect(result.current.unreachable).toBe(false);
  });

  it('never sets unreachable for HaNotConfiguredError', async () => {
    fetchMock.mockResolvedValue(json({ error: 'none', code: 'ha_not_configured' }, 503));
    const { result } = renderHook(() => useCalendarEvents(true));

    await act(async () => { await result.current.fetchCalendars(); });
    await act(async () => { await result.current.fetchCalendars(); });
    await act(async () => { await result.current.fetchCalendars(); });

    expect(result.current.unreachable).toBe(false);
  });

  it('sets unreachable after two consecutive event-fetch HaUnreachableError failures', async () => {
    fetchMock.mockImplementation((url: string) => (
      url.endsWith('/api/calendars')
        ? Promise.resolve(json(CALENDARS))
        : Promise.reject(new TypeError('Failed to fetch'))
    ));
    const { result } = renderHook(() => useCalendarEvents(true));

    await act(async () => { await result.current.fetchEvents(START, END); });
    expect(result.current.unreachable).toBe(false);

    await act(async () => { await result.current.fetchEvents(START, END); });
    expect(result.current.unreachable).toBe(true);
  });

  it('keeps the last loaded window when later event fetches stay unreachable', async () => {
    const event = {
      uid: 'evt-1',
      summary: 'Dinner',
      start: { dateTime: START, date: '' },
      end: { dateTime: END, date: '' },
    };
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/calendars')) return Promise.resolve(json(CALENDARS));
      return Promise.resolve(json([event]));
    });
    const { result } = renderHook(() => useCalendarEvents(true));

    await act(async () => { await result.current.fetchEvents(START, END); });
    expect(result.current.events).toHaveLength(1);
    expect(result.current.events[0].title).toBe('Dinner');

    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/calendars')) return Promise.resolve(json(CALENDARS));
      return Promise.reject(new TypeError('Failed to fetch'));
    });

    await act(async () => { await result.current.fetchEvents(START, END); });
    expect(result.current.events).toHaveLength(1);
    expect(result.current.unreachable).toBe(false);
    expect(result.current.loadedRanges.length).toBeGreaterThan(0);

    await act(async () => { await result.current.fetchEvents(START, END); });
    expect(result.current.events).toHaveLength(1);
    expect(result.current.unreachable).toBe(true);
  });

  it('records the range when the first calendars request is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useCalendarEvents(true));

    await act(async () => { await result.current.fetchEvents(START, END); });

    expect(result.current.events).toEqual([]);
    expect(result.current.loadedRanges.length).toBeGreaterThan(0);
    expect(result.current.unreachable).toBe(false);
  });

  it('keeps events from a calendar that stayed unreachable while another loaded', async () => {
    const calendars = [
      { entity_id: 'calendar.family', name: 'Family' },
      { entity_id: 'calendar.work', name: 'Work' },
    ];
    const familyEvent = {
      uid: 'fam-1',
      summary: 'Dinner',
      start: { dateTime: START, date: '' },
      end: { dateTime: END, date: '' },
    };
    const workEvent = {
      uid: 'work-1',
      summary: 'Standup',
      start: { dateTime: START, date: '' },
      end: { dateTime: END, date: '' },
    };
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/calendars')) return Promise.resolve(json(calendars));
      if (url.includes('calendar.family')) return Promise.resolve(json([familyEvent]));
      return Promise.resolve(json([workEvent]));
    });
    const { result } = renderHook(() => useCalendarEvents(true));

    await act(async () => { await result.current.fetchEvents(START, END); });
    expect(result.current.events.map((event) => event.title).sort()).toEqual(['Dinner', 'Standup']);

    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/api/calendars')) return Promise.resolve(json(calendars));
      if (url.includes('calendar.family')) return Promise.resolve(json([familyEvent]));
      return Promise.reject(new TypeError('Failed to fetch'));
    });

    await act(async () => { await result.current.fetchEvents(START, END); });
    expect(result.current.events.map((event) => event.title).sort()).toEqual(['Dinner', 'Standup']);
    expect(result.current.unreachable).toBe(false);

    await act(async () => { await result.current.fetchEvents(START, END); });
    expect(result.current.events.map((event) => event.title).sort()).toEqual(['Dinner', 'Standup']);
    expect(result.current.unreachable).toBe(true);
  });
});
