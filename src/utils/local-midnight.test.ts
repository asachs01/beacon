import { afterEach, describe, expect, it } from 'vitest';
import { localDayKey } from '../api/date-keys';
import { msUntilNextLocalMidnight } from './local-midnight';

describe('msUntilNextLocalMidnight', () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('is the time remaining until the next local midnight on a 24-hour day', () => {
    process.env.TZ = 'America/Phoenix';
    const at = new Date(2026, 5, 15, 23, 0, 0);
    expect(msUntilNextLocalMidnight(at)).toBe(60 * 60 * 1000);
    const next = new Date(at.getTime() + msUntilNextLocalMidnight(at));
    expect(localDayKey(next)).toBe('2026-06-16');
    expect(next.getHours()).toBe(0);
    expect(next.getMinutes()).toBe(0);
  });

  it('from exactly midnight waits until the following midnight', () => {
    process.env.TZ = 'America/Phoenix';
    const at = new Date(2026, 5, 16, 0, 0, 0, 0);
    expect(msUntilNextLocalMidnight(at)).toBe(24 * 60 * 60 * 1000);
    expect(localDayKey(new Date(at.getTime() + msUntilNextLocalMidnight(at)))).toBe('2026-06-17');
  });

  it('uses the 23-hour spring-forward day in America/New_York', () => {
    process.env.TZ = 'America/New_York';
    // 2026-03-08 02:00 EST jumps to 03:00 EDT. 00:30 is 22.5 hours before the next midnight.
    const at = new Date(2026, 2, 8, 0, 30, 0);
    expect(localDayKey(at)).toBe('2026-03-08');
    expect(msUntilNextLocalMidnight(at)).toBe(22.5 * 60 * 60 * 1000);
    const next = new Date(at.getTime() + msUntilNextLocalMidnight(at));
    expect(localDayKey(next)).toBe('2026-03-09');
    expect(next.getHours()).toBe(0);
    expect(next.getMinutes()).toBe(0);
  });

  it('uses the 25-hour fall-back day, including both 1:30am occurrences', () => {
    process.env.TZ = 'America/New_York';
    // 2026-11-01 02:00 EDT falls back to 01:00 EST. 00:30 is 24.5 hours before the next midnight.
    const before = new Date(2026, 10, 1, 0, 30, 0);
    expect(localDayKey(before)).toBe('2026-11-01');
    expect(msUntilNextLocalMidnight(before)).toBe(24.5 * 60 * 60 * 1000);
    const next = new Date(before.getTime() + msUntilNextLocalMidnight(before));
    expect(localDayKey(next)).toBe('2026-11-02');
    expect(next.getHours()).toBe(0);

    // First 1:30 is still EDT; the second 1:30 is EST. Both resolve to Nov 2 00:00.
    const first = new Date('2026-11-01T05:30:00.000Z');
    const second = new Date('2026-11-01T06:30:00.000Z');
    expect(first.getHours()).toBe(1);
    expect(second.getHours()).toBe(1);
    expect(msUntilNextLocalMidnight(first)).toBe(23.5 * 60 * 60 * 1000);
    expect(msUntilNextLocalMidnight(second)).toBe(22.5 * 60 * 60 * 1000);
    expect(localDayKey(new Date(first.getTime() + msUntilNextLocalMidnight(first)))).toBe('2026-11-02');
    expect(localDayKey(new Date(second.getTime() + msUntilNextLocalMidnight(second)))).toBe('2026-11-02');
  });
});
