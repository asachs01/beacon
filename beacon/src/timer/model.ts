/**
 * Countdown timers keyed by a wall-clock end time.
 *
 * A running timer stores `endsAt` (epoch ms). The display subtracts
 * `Date.now()` from that timestamp, so the countdown stays correct when the
 * tab is in the background, the tablet sleeps, or Beacon reloads. Pausing
 * snapshots the remaining time and clears `endsAt` until the timer resumes.
 */

export const TIMERS_STORAGE_KEY = 'beacon-timers';
export const TIMER_STORAGE_VERSION = 1;

/** Shortest countdown a person can start or adjust to. */
export const MIN_DURATION_MS = 1000;
/** Longest countdown: 24 hours. */
export const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
export const ADJUST_MS = 60_000;
export const MAX_TIMERS = 20;
export const MAX_NAME_LENGTH = 80;

export const PRESETS = [
  { label: '1m', seconds: 60 },
  { label: '5m', seconds: 300 },
  { label: '10m', seconds: 600 },
  { label: '15m', seconds: 900 },
  { label: '30m', seconds: 1800 },
  { label: '1h', seconds: 3600 },
] as const;

export type TimerStatus = 'running' | 'paused' | 'finished';

export interface CountdownTimer {
  id: string;
  name: string;
  /** Full length used when the alarm is dismissed. */
  durationMs: number;
  /** Epoch ms when a running timer hits zero. Null while paused or finished. */
  endsAt: number | null;
  /** Remaining ms while paused. Ignored while running. */
  remainingMs: number;
  status: TimerStatus;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function newTimerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function sanitizeName(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, MAX_NAME_LENGTH);
}

function isWhole(value: number): boolean {
  return Number.isInteger(value);
}

/** Hours 0–24, minutes 0–59, seconds 0–59. Zero and anything over 24h is rejected. */
export function durationFromParts(hours: number, minutes: number, seconds: number): number | null {
  if (!isWhole(hours) || !isWhole(minutes) || !isWhole(seconds)) return null;
  if (hours < 0 || minutes < 0 || seconds < 0) return null;
  if (hours > 24 || minutes > 59 || seconds > 59) return null;
  const ms = (hours * 3600 + minutes * 60 + seconds) * 1000;
  if (ms < MIN_DURATION_MS || ms > MAX_DURATION_MS) return null;
  return ms;
}

/** Parse one stepper field. Empty counts as 0. Non-digits and out-of-range values are rejected. */
export function parseTimePart(raw: string, max: number): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return 0;
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (n > max) return null;
  return n;
}

/**
 * Format milliseconds as `m:ss` or `h:mm:ss`.
 *
 * Countdowns pass `'up'` so a 5:00 timer stays `05:00` until a full second
 * has elapsed, and the last second stays `00:01` until the timer finishes.
 * The stopwatch passes `'down'` (the default) so partial seconds do not
 * tick early.
 */
export function formatTimerMs(totalMs: number, rounding: 'down' | 'up' = 'down'): string {
  const round = rounding === 'up' ? Math.ceil : Math.floor;
  const totalSec = Math.max(0, round(totalMs / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function remainingOf(timer: CountdownTimer, now: number): number {
  if (timer.status === 'finished') return 0;
  if (timer.status === 'running' && timer.endsAt != null) {
    return Math.max(0, timer.endsAt - now);
  }
  return Math.max(0, timer.remainingMs);
}

function validDuration(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const ms = Math.round(value);
  if (ms < MIN_DURATION_MS || ms > MAX_DURATION_MS) return null;
  return ms;
}

function finishedTimer(id: string, name: string, durationMs: number): CountdownTimer {
  return { id, name, durationMs, endsAt: null, remainingMs: 0, status: 'finished' };
}

function sanitizeTimer(value: unknown, now: number): CountdownTimer | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string') return null;
  const id = value.id.trim().slice(0, 80);
  if (!id) return null;

  const durationMs = validDuration(value.durationMs);
  if (durationMs == null) return null;
  const name = sanitizeName(value.name) || 'Timer';
  const status = value.status;

  if (status === 'finished') {
    return finishedTimer(id, name, durationMs);
  }

  if (status === 'paused') {
    if (typeof value.remainingMs !== 'number' || !Number.isFinite(value.remainingMs)) return null;
    const remainingMs = Math.round(value.remainingMs);
    if (remainingMs <= 0) return finishedTimer(id, name, durationMs);
    if (remainingMs > MAX_DURATION_MS) return null;
    return {
      id,
      name,
      durationMs: Math.max(durationMs, remainingMs),
      endsAt: null,
      remainingMs,
      status: 'paused',
    };
  }

  if (status === 'running') {
    if (typeof value.endsAt === 'number' && Number.isFinite(value.endsAt)) {
      if (value.endsAt <= now) return finishedTimer(id, name, durationMs);
      if (value.endsAt > now + MAX_DURATION_MS + 60_000) return null;
      return {
        id,
        name,
        durationMs,
        endsAt: value.endsAt,
        remainingMs: value.endsAt - now,
        status: 'running',
      };
    }
    if (typeof value.remainingMs === 'number' && Number.isFinite(value.remainingMs)) {
      const remainingMs = Math.round(value.remainingMs);
      if (remainingMs >= MIN_DURATION_MS && remainingMs <= MAX_DURATION_MS) {
        return {
          id,
          name,
          durationMs: Math.max(durationMs, remainingMs),
          endsAt: null,
          remainingMs,
          status: 'paused',
        };
      }
    }
  }

  return null;
}

/** Read persisted timers. Corrupt JSON, bad entries, and duplicates are dropped. */
export function parseStoredTimers(raw: string | null, now: number): CountdownTimer[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  const list = Array.isArray(data) ? data : isRecord(data) ? data.timers : null;
  if (!Array.isArray(list)) return [];

  const out: CountdownTimer[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const timer = sanitizeTimer(item, now);
    if (!timer || seen.has(timer.id)) continue;
    seen.add(timer.id);
    out.push(timer);
    if (out.length >= MAX_TIMERS) break;
  }
  return out;
}

export function loadTimers(storage: StorageLike | null, now: number): CountdownTimer[] {
  if (!storage) return [];
  try {
    return parseStoredTimers(storage.getItem(TIMERS_STORAGE_KEY), now);
  } catch {
    return [];
  }
}

export function saveTimers(storage: StorageLike | null, timers: CountdownTimer[]): void {
  if (!storage) return;
  try {
    storage.setItem(
      TIMERS_STORAGE_KEY,
      JSON.stringify({ version: TIMER_STORAGE_VERSION, timers }),
    );
  } catch {
    /* private mode or a full disk — the in-memory timers still run */
  }
}

export function createCountdown(
  name: string,
  durationMs: number,
  now: number,
  id?: string,
): CountdownTimer | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs)) return null;
  const ms = Math.round(durationMs);
  if (ms < MIN_DURATION_MS || ms > MAX_DURATION_MS) return null;
  const cleaned = sanitizeName(name) || 'Timer';
  const timerId = id?.trim() ? id.trim().slice(0, 80) : newTimerId();
  return {
    id: timerId,
    name: cleaned,
    durationMs: ms,
    remainingMs: ms,
    endsAt: now + ms,
    status: 'running',
  };
}

/** Mark running timers whose end time has passed. Returns the same array when nothing changed. */
export function reconcileTimers(timers: CountdownTimer[], now: number): CountdownTimer[] {
  let changed = false;
  const next = timers.map((timer) => {
    if (timer.status !== 'running' || timer.endsAt == null || timer.endsAt > now) return timer;
    changed = true;
    return finishedTimer(timer.id, timer.name, timer.durationMs);
  });
  return changed ? next : timers;
}

export function pauseCountdown(timer: CountdownTimer, now: number): CountdownTimer {
  if (timer.status !== 'running') return timer;
  const remaining = remainingOf(timer, now);
  if (remaining <= 0) return finishedTimer(timer.id, timer.name, timer.durationMs);
  return { ...timer, status: 'paused', endsAt: null, remainingMs: remaining };
}

export function resumeCountdown(timer: CountdownTimer, now: number): CountdownTimer {
  if (timer.status !== 'paused') return timer;
  if (timer.remainingMs <= 0) return finishedTimer(timer.id, timer.name, timer.durationMs);
  return {
    ...timer,
    status: 'running',
    endsAt: now + timer.remainingMs,
  };
}

/** Stop the alarm and leave the timer ready to start again at its full length. */
export function dismissCountdown(timer: CountdownTimer): CountdownTimer {
  if (timer.status !== 'finished') return timer;
  return {
    ...timer,
    status: 'paused',
    endsAt: null,
    remainingMs: timer.durationMs,
  };
}

/**
 * Add or remove time. A negative adjustment never finishes the timer; it
 * stops at one second. `+1m` on a finished timer starts a fresh minute.
 */
export function adjustCountdown(timer: CountdownTimer, deltaMs: number, now: number): CountdownTimer {
  if (!Number.isFinite(deltaMs) || deltaMs === 0) return timer;

  if (timer.status === 'finished') {
    if (deltaMs < 0) return timer;
    const duration = Math.min(MAX_DURATION_MS, Math.max(MIN_DURATION_MS, Math.round(deltaMs)));
    return {
      ...timer,
      status: 'running',
      durationMs: duration,
      remainingMs: duration,
      endsAt: now + duration,
    };
  }

  const current = remainingOf(timer, now);
  let next = current + deltaMs;
  if (next > MAX_DURATION_MS) next = MAX_DURATION_MS;
  if (next < MIN_DURATION_MS) next = MIN_DURATION_MS;
  if (next === current) return timer;

  const durationMs = Math.min(MAX_DURATION_MS, Math.max(timer.durationMs, next));
  if (timer.status === 'running') {
    return { ...timer, durationMs, remainingMs: next, endsAt: now + next };
  }
  return { ...timer, durationMs, remainingMs: next, endsAt: null };
}
