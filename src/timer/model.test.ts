import { describe, expect, it } from 'vitest';
import {
  ADJUST_MS,
  MAX_DURATION_MS,
  MAX_TIMERS,
  MIN_DURATION_MS,
  TIMERS_STORAGE_KEY,
  adjustCountdown,
  createCountdown,
  durationFromParts,
  formatTimerMs,
  loadTimers,
  parseStoredTimers,
  parseTimePart,
  pauseCountdown,
  remainingOf,
  resumeCountdown,
  saveTimers,
} from './model';

const T0 = Date.parse('2026-06-01T12:00:00.000Z');

describe('custom timer lengths', () => {
  it('accepts a normal minutes/seconds length and the 24 hour cap', () => {
    expect(durationFromParts(0, 7, 0)).toBe(7 * 60 * 1000);
    expect(durationFromParts(0, 12, 30)).toBe(12 * 60 * 1000 + 30 * 1000);
    expect(durationFromParts(1, 0, 0)).toBe(60 * 60 * 1000);
    expect(durationFromParts(24, 0, 0)).toBe(MAX_DURATION_MS);
    expect(parseTimePart('7', 59)).toBe(7);
    expect(parseTimePart('00', 59)).toBe(0);
    expect(parseTimePart('', 59)).toBe(0);
  });

  it('rejects zero, negative, and non-numeric lengths', () => {
    expect(durationFromParts(0, 0, 0)).toBeNull();
    expect(durationFromParts(0, -1, 0)).toBeNull();
    expect(durationFromParts(0, 1.5, 0)).toBeNull();
    expect(durationFromParts(24, 0, 1)).toBeNull();
    expect(durationFromParts(0, 60, 0)).toBeNull();
    expect(parseTimePart('-1', 59)).toBeNull();
    expect(parseTimePart('abc', 59)).toBeNull();
    expect(parseTimePart('99', 59)).toBeNull();
    expect(createCountdown('Pasta', 0, T0)).toBeNull();
    expect(createCountdown('Pasta', -5000, T0)).toBeNull();
    expect(createCountdown('Pasta', Number.NaN, T0)).toBeNull();
    expect(createCountdown('Pasta', MAX_DURATION_MS + 1, T0)).toBeNull();
  });
});

describe('formatTimerMs', () => {
  it('rounds a countdown up and stopwatch time down', () => {
    expect(formatTimerMs(5 * 60_000, 'up')).toBe('05:00');
    expect(formatTimerMs(5 * 60_000 - 250, 'up')).toBe('05:00');
    expect(formatTimerMs(999, 'up')).toBe('00:01');
    expect(formatTimerMs(1, 'up')).toBe('00:01');
    expect(formatTimerMs(0, 'up')).toBe('00:00');
    expect(formatTimerMs(60 * 60_000 - 1, 'up')).toBe('1:00:00');

    expect(formatTimerMs(5 * 60_000 - 250, 'down')).toBe('04:59');
    expect(formatTimerMs(250)).toBe('00:00');
    expect(formatTimerMs(1499)).toBe('00:01');
  });
});

describe('endsAt countdown', () => {
  it('keeps the end timestamp and derives remaining time from the clock', () => {
    const timer = createCountdown('Pasta', 60_000, T0);
    expect(timer).not.toBeNull();
    expect(timer!.endsAt).toBe(T0 + 60_000);
    expect(timer!.remainingMs).toBe(60_000);
    expect(remainingOf(timer!, T0)).toBe(60_000);
    expect(remainingOf(timer!, T0 + 10_000)).toBe(50_000);
    // Reading the clock does not decrement the stored snapshot.
    expect(timer!.remainingMs).toBe(60_000);
    expect(timer!.endsAt).toBe(T0 + 60_000);
  });

  it('pauses by snapshotting remaining time, then resumes from a new end time', () => {
    const running = createCountdown('Pasta', 60_000, T0)!;
    const paused = pauseCountdown(running, T0 + 10_000);
    expect(paused.status).toBe('paused');
    expect(paused.endsAt).toBeNull();
    expect(paused.remainingMs).toBe(50_000);
    expect(remainingOf(paused, T0 + 99_000)).toBe(50_000);

    const resumed = resumeCountdown(paused, T0 + 100_000);
    expect(resumed.status).toBe('running');
    expect(resumed.endsAt).toBe(T0 + 150_000);
    expect(remainingOf(resumed, T0 + 110_000)).toBe(40_000);
  });
});

describe('+1m / -1m', () => {
  it('adds and removes a minute from a running timer', () => {
    const timer = createCountdown('Rice', 5 * 60_000, T0)!;
    const plus = adjustCountdown(timer, ADJUST_MS, T0);
    expect(remainingOf(plus, T0)).toBe(6 * 60_000);
    expect(plus.endsAt).toBe(T0 + 6 * 60_000);

    const minus = adjustCountdown(plus, -ADJUST_MS, T0);
    expect(remainingOf(minus, T0)).toBe(5 * 60_000);
    expect(minus.status).toBe('running');
  });

  it('clamps a too-large reduction to one second instead of finishing', () => {
    const timer = createCountdown('Eggs', 30_000, T0)!;
    const next = adjustCountdown(timer, -ADJUST_MS, T0);
    expect(next.status).toBe('running');
    expect(remainingOf(next, T0)).toBe(MIN_DURATION_MS);
    expect(next.endsAt).toBe(T0 + MIN_DURATION_MS);
  });

  it('does not grow past 24 hours', () => {
    const timer = createCountdown('Long', MAX_DURATION_MS, T0)!;
    expect(adjustCountdown(timer, ADJUST_MS, T0)).toBe(timer);
  });

  it('starts a fresh minute from a finished timer', () => {
    const finished = {
      ...createCountdown('Tea', 60_000, T0)!,
      status: 'finished' as const,
      endsAt: null,
      remainingMs: 0,
    };
    const next = adjustCountdown(finished, ADJUST_MS, T0 + 60_000);
    expect(next.status).toBe('running');
    expect(remainingOf(next, T0 + 60_000)).toBe(ADJUST_MS);
    expect(adjustCountdown(finished, -ADJUST_MS, T0)).toBe(finished);
  });
});

describe('localStorage sanitize', () => {
  it('returns an empty list for corrupt storage and never throws', () => {
    expect(parseStoredTimers(null, T0)).toEqual([]);
    expect(parseStoredTimers('{', T0)).toEqual([]);
    expect(parseStoredTimers('[]', T0)).toEqual([]);
    expect(parseStoredTimers('{"timers":"nope"}', T0)).toEqual([]);
    expect(parseStoredTimers('{"timers":[null, 4, "x"]}', T0)).toEqual([]);

    const throwing = {
      getItem(): string {
        throw new Error('denied');
      },
      setItem(): void {
        throw new Error('full');
      },
    };
    expect(loadTimers(throwing, T0)).toEqual([]);
    expect(() => saveTimers(throwing, [])).not.toThrow();
  });

  it('keeps valid timers, drops junk, and finishes a timer whose end time has passed', () => {
    const raw = JSON.stringify({
      version: 1,
      timers: [
        { id: '', name: 'blank', durationMs: 5000, status: 'running', endsAt: T0 + 5000, remainingMs: 5000 },
        { id: 'ok', name: ' Soup ', durationMs: 120_000, status: 'running', endsAt: T0 + 90_000, remainingMs: 120_000, extra: true },
        { id: 'ok', name: 'duplicate', durationMs: 120_000, status: 'paused', remainingMs: 1000 },
        { id: 'huge', name: 'Huge', durationMs: 9e15, status: 'running', endsAt: T0 + 1000, remainingMs: 1000 },
        { id: 'late', name: 'Old', durationMs: 5000, status: 'running', endsAt: T0 - 10, remainingMs: 5000 },
        { id: 'rest', name: 'Rest', durationMs: 60_000, status: 'paused', endsAt: T0 + 99999, remainingMs: 15_000 },
      ],
    });

    const loaded = parseStoredTimers(raw, T0);
    expect(loaded.map((timer) => timer.id)).toEqual(['ok', 'late', 'rest']);
    expect(loaded[0]).toMatchObject({
      name: 'Soup',
      status: 'running',
      endsAt: T0 + 90_000,
      remainingMs: 90_000,
    });
    expect(loaded[1]).toMatchObject({ status: 'finished', endsAt: null, remainingMs: 0 });
    expect(loaded[2]).toMatchObject({ status: 'paused', endsAt: null, remainingMs: 15_000 });
  });

  it('caps how many timers a corrupted blob can restore', () => {
    const timers = Array.from({ length: MAX_TIMERS + 5 }, (_, i) => ({
      id: `t-${i}`,
      name: `Timer ${i}`,
      durationMs: 60_000,
      status: 'paused',
      endsAt: null,
      remainingMs: 60_000,
    }));
    expect(parseStoredTimers(JSON.stringify({ timers }), T0)).toHaveLength(MAX_TIMERS);
  });

  it('round-trips through storage without moving a running end time', () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => { memory.set(key, value); },
    };
    const timer = createCountdown('Pasta', 60_000, T0, 'pasta')!;
    saveTimers(storage, [timer]);
    const restored = loadTimers(storage, T0 + 5_000);
    expect(storage.getItem(TIMERS_STORAGE_KEY)).toContain('"endsAt"');
    expect(restored[0].endsAt).toBe(T0 + 60_000);
    expect(remainingOf(restored[0], T0 + 5_000)).toBe(55_000);
  });
});
