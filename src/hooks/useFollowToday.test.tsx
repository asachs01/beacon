import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { addDays } from 'date-fns';
import { StrictMode, useState } from 'react';
import { localDayKey } from '../api/date-keys';
import { msUntilNextLocalMidnight } from '../utils/local-midnight';
import {
  resetLocalCalendarDayForTests,
  useFollowToday,
  useTodayAnchor,
} from './useLocalCalendarDay';

/**
 * App keeps the Dashboard's selected day in `useFollowToday()` (`dashboardDate`).
 * These cases are that state: follow today across midnight and wake, and leave
 * a day the user opened themselves alone.
 */
describe('dashboardDate midnight rollover', () => {
  const originalTz = process.env.TZ;

  beforeEach(() => {
    process.env.TZ = 'America/Phoenix';
    resetLocalCalendarDayForTests();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 22, 0, 0));
  });

  afterEach(() => {
    resetLocalCalendarDayForTests();
    vi.useRealTimers();
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  async function reachNextMidnight() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(msUntilNextLocalMidnight());
    });
  }

  it('advances dashboardDate to the new day when the view is still on today', async () => {
    const { result } = renderHook(() => useFollowToday(), { wrapper: StrictMode });
    expect(localDayKey(result.current[0])).toBe('2026-06-15');

    await reachNextMidnight();

    expect(localDayKey(result.current[0])).toBe('2026-06-16');
    expect(localDayKey(new Date())).toBe('2026-06-16');
  });

  it('leaves a manually selected tomorrow or yesterday in place', async () => {
    const { result } = renderHook(() => useFollowToday());
    const tomorrow = addDays(result.current[0], 1);
    const yesterday = addDays(result.current[0], -1);

    act(() => {
      result.current[1](tomorrow);
    });
    const tomorrowMs = result.current[0].getTime();
    expect(localDayKey(result.current[0])).toBe('2026-06-16');

    await reachNextMidnight();

    expect(result.current[0].getTime()).toBe(tomorrowMs);
    expect(localDayKey(result.current[0])).toBe('2026-06-16');

    act(() => {
      result.current[1](yesterday);
    });
    const yesterdayMs = result.current[0].getTime();
    expect(localDayKey(result.current[0])).toBe('2026-06-14');

    await reachNextMidnight();

    expect(result.current[0].getTime()).toBe(yesterdayMs);
    expect(localDayKey(result.current[0])).toBe('2026-06-14');
  });

  it('advances when the page becomes visible after sleep past midnight while on today', () => {
    const { result } = renderHook(() => useFollowToday());
    expect(localDayKey(result.current[0])).toBe('2026-06-15');

    act(() => {
      vi.setSystemTime(new Date(2026, 5, 16, 7, 30, 0));
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(localDayKey(result.current[0])).toBe('2026-06-16');
  });

  it('does not move a manually selected day when waking after midnight', () => {
    const { result } = renderHook(() => useFollowToday());
    act(() => {
      result.current[1](addDays(result.current[0], 2));
    });
    const chosenMs = result.current[0].getTime();
    expect(localDayKey(result.current[0])).toBe('2026-06-17');

    act(() => {
      vi.setSystemTime(new Date(2026, 5, 16, 7, 30, 0));
      window.dispatchEvent(new Event('focus'));
    });

    expect(result.current[0].getTime()).toBe(chosenMs);
    expect(localDayKey(result.current[0])).toBe('2026-06-17');
  });

  it('catches a missed midnight timeout on the next safety check', async () => {
    const { result } = renderHook(() => useFollowToday());

    act(() => {
      vi.setSystemTime(new Date(2026, 5, 16, 0, 5, 0));
    });
    expect(localDayKey(result.current[0])).toBe('2026-06-15');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(localDayKey(result.current[0])).toBe('2026-06-16');
  });

  it('does not advance before local midnight when the timer wakes early', async () => {
    const { result } = renderHook(() => useFollowToday());
    const delay = msUntilNextLocalMidnight();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(delay - 1000);
    });
    expect(localDayKey(result.current[0])).toBe('2026-06-15');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(localDayKey(result.current[0])).toBe('2026-06-16');
  });

  it('rolls a 23-hour spring-forward day when local midnight arrives', async () => {
    process.env.TZ = 'America/New_York';
    resetLocalCalendarDayForTests();
    vi.setSystemTime(new Date(2026, 2, 8, 0, 30, 0));
    const { result } = renderHook(() => useFollowToday());
    expect(localDayKey(result.current[0])).toBe('2026-03-08');
    expect(msUntilNextLocalMidnight()).toBe(22.5 * 60 * 60 * 1000);

    await reachNextMidnight();

    expect(localDayKey(result.current[0])).toBe('2026-03-09');
  });

  it('waits out a 25-hour fall-back day instead of rolling 24 hours after the previous midnight', async () => {
    process.env.TZ = 'America/New_York';
    resetLocalCalendarDayForTests();
    vi.setSystemTime(new Date(2026, 10, 1, 0, 30, 0));
    const { result } = renderHook(() => useFollowToday());
    expect(localDayKey(result.current[0])).toBe('2026-11-01');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    });
    expect(localDayKey(new Date())).toBe('2026-11-01');
    expect(localDayKey(result.current[0])).toBe('2026-11-01');

    await reachNextMidnight();
    expect(localDayKey(result.current[0])).toBe('2026-11-02');
  });
});

describe('week and month anchors', () => {
  beforeEach(() => {
    resetLocalCalendarDayForTests();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 26, 23, 50, 0));
  });

  afterEach(() => {
    resetLocalCalendarDayForTests();
    vi.useRealTimers();
  });

  it('follows today while the current period is showing and holds a period the user opened', async () => {
    const { result } = renderHook(() => {
      const [follow, setFollow] = useState(true);
      const anchor = useTodayAnchor(follow);
      return { anchor, setFollow };
    });
    expect(localDayKey(result.current.anchor)).toBe('2026-09-26');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(msUntilNextLocalMidnight());
    });
    expect(localDayKey(result.current.anchor)).toBe('2026-09-27');

    act(() => {
      result.current.setFollow(false);
    });
    const held = result.current.anchor.getTime();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(msUntilNextLocalMidnight());
    });
    expect(result.current.anchor.getTime()).toBe(held);
    expect(localDayKey(result.current.anchor)).toBe('2026-09-27');

    act(() => {
      result.current.setFollow(true);
    });
    expect(localDayKey(result.current.anchor)).toBe('2026-09-28');
  });
});
