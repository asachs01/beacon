import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { startOfDay } from 'date-fns';
import { localDayKey } from '../api/date-keys';
import { bindPageWake, msUntilNextLocalMidnight } from '../utils/local-midnight';

/**
 * How often to re-read the local day if the midnight timeout was delayed,
 * dropped, or fired early. A visible kiosk still rolls over on the exact
 * timeout; this only bounds the error.
 */
const SAFETY_CHECK_MS = 60_000;

type Listener = () => void;

let snapshotKey = '';
let snapshot: Date | null = null;
let stopWatch: (() => void) | null = null;
const listeners = new Set<Listener>();

function readSnapshot(): Date {
  const key = localDayKey();
  if (snapshot && snapshotKey === key) return snapshot;
  snapshotKey = key;
  snapshot = startOfDay(new Date());
  return snapshot;
}

function ensureWatch(): void {
  if (stopWatch || typeof window === 'undefined') return;
  let timeout = 0;
  let interval = 0;

  const notifyIfChanged = () => {
    const before = snapshot;
    const next = readSnapshot();
    if (next !== before) listeners.forEach((listener) => listener());
  };

  // Re-arm after every fire. An early timer (the local day has not changed)
  // schedules whatever is left, which is what keeps a 23-hour or 25-hour
  // civil day and a drifting timeout on the real next midnight.
  const arm = () => {
    window.clearTimeout(timeout);
    timeout = window.setTimeout(() => {
      notifyIfChanged();
      arm();
    }, msUntilNextLocalMidnight());
  };

  arm();
  interval = window.setInterval(notifyIfChanged, SAFETY_CHECK_MS);
  const unbindWake = bindPageWake(notifyIfChanged);
  stopWatch = () => {
    window.clearTimeout(timeout);
    window.clearInterval(interval);
    unbindWake();
  };
}

function haltWatch(): void {
  const halt = stopWatch;
  stopWatch = null;
  halt?.();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  ensureWatch();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) haltWatch();
  };
}

function getSnapshot(): Date {
  return readSnapshot();
}

/** Local midnight for the current civil day. Updates at midnight and on wake. */
export function useLocalCalendarDay(): Date {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Selected day that follows "today" only while the user is still on it.
 *
 * `baselineToday` is the civil day we last observed. When the clock rolls
 * to a new day, the selection moves forward only if it still equals that
 * previous today. A day the user opened on purpose (yesterday, tomorrow,
 * next week) stays put. Once that chosen day *is* today, the next midnight
 * follows again — they are looking at today.
 */
export function useFollowToday(): [Date, (date: Date) => void] {
  const today = useLocalCalendarDay();
  const [selected, setSelected] = useState(() => startOfDay(new Date()));
  const [baselineToday, setBaselineToday] = useState(() => today);

  if (today.getTime() !== baselineToday.getTime()) {
    setBaselineToday(today);
    if (startOfDay(selected).getTime() === baselineToday.getTime()) {
      setSelected(today);
    }
  }

  const select = useCallback((date: Date) => {
    setSelected(startOfDay(date));
  }, []);

  return [selected, select];
}

/**
 * Anchor for a week or month offset.
 *
 * Offset 0 means "the period that contains today", so the anchor tracks the
 * civil day and the visible week/month rolls when today leaves it. Any other
 * offset is a period the user navigated to; the anchor freezes so the next
 * midnight does not slide that period forward.
 */
export function useTodayAnchor(follow: boolean): Date {
  const today = useLocalCalendarDay();
  const [frozen, setFrozen] = useState(() => today);

  if (follow && frozen.getTime() !== today.getTime()) {
    setFrozen(today);
  }

  return follow ? today : frozen;
}

/** Clock that keeps moving across midnight and catches up when the page wakes. */
export function useTickingNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  const calendarDay = useLocalCalendarDay();

  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = window.setInterval(tick, intervalMs);
    const unbind = bindPageWake(tick);
    return () => {
      window.clearInterval(timer);
      unbind();
    };
  }, [intervalMs]);

  useEffect(() => {
    setNow((current) => (
      localDayKey(current) === localDayKey(calendarDay) ? current : new Date()
    ));
  }, [calendarDay]);

  return now;
}

/** Drop the shared day watcher. Tests call this so a fake-timer session cannot leak. */
export function resetLocalCalendarDayForTests(): void {
  listeners.clear();
  haltWatch();
  snapshot = null;
  snapshotKey = '';
}
