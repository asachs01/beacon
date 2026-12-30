import { describe, expect, it } from 'vitest';
import {
  canOfferSeriesAllScope,
  masterTimesForSeriesAllEdit,
  occurrenceTimesChanged,
  SERIES_ALL_SPAN,
} from './series-all';

describe('series-all scope helpers', () => {
  it('uses THIS_AND_FUTURE span for whole-series master mutations', () => {
    // Matches EventSpan.THIS_AND_FUTURE_EVENTS → iOS EKSpan.futureEvents.
    expect(SERIES_ALL_SPAN).toBe(1);
  });

  it('applies the occurrence time delta to the series master start', () => {
    // Series starts Monday 9:00; user edits Wednesday occurrence to 10:30–11:30.
    const seriesStartMs = Date.parse('2026-04-06T09:00:00'); // Mon
    const instanceStartMs = Date.parse('2026-04-08T09:00:00'); // Wed
    const newStartMs = Date.parse('2026-04-08T10:30:00');
    const newEndMs = Date.parse('2026-04-08T11:30:00');

    const master = masterTimesForSeriesAllEdit({
      seriesStartMs,
      instanceStartMs,
      newStartMs,
      newEndMs,
      allDay: false,
    });

    expect(master.startMs).toBe(Date.parse('2026-04-06T10:30:00'));
    expect(master.endMs).toBe(Date.parse('2026-04-06T11:30:00'));
    expect(master.allDay).toBe(false);
  });

  it('does not re-anchor the series to the edited occurrence day', () => {
    const seriesStartMs = Date.parse('2026-04-01T16:00:00');
    const instanceStartMs = Date.parse('2026-04-15T16:00:00');
    const newStartMs = Date.parse('2026-04-15T16:00:00'); // title-only; same wall time
    const newEndMs = Date.parse('2026-04-15T17:00:00');
    const master = masterTimesForSeriesAllEdit({
      seriesStartMs,
      instanceStartMs,
      newStartMs,
      newEndMs,
      allDay: false,
    });
    expect(master.startMs).toBe(seriesStartMs);
    expect(master.endMs).toBe(Date.parse('2026-04-01T17:00:00'));
  });

  it('hides all when times changed without a series start', () => {
    expect(canOfferSeriesAllScope({ timesChanged: true, seriesStartMs: undefined })).toBe(false);
    expect(canOfferSeriesAllScope({ timesChanged: true, seriesStartMs: 1_700_000_000_000 })).toBe(true);
    expect(canOfferSeriesAllScope({ timesChanged: false })).toBe(true);
  });

  it('detects occurrence time edits from mutation payloads', () => {
    expect(
      occurrenceTimesChanged(
        { start: '2026-04-08T09:00:00', end: '2026-04-08T10:00:00', allDay: false },
        { start_date_time: '2026-04-08T10:30:00', end_date_time: '2026-04-08T11:30:00' },
      ),
    ).toBe(true);
    expect(
      occurrenceTimesChanged(
        { start: '2026-04-08T09:00:00', end: '2026-04-08T10:00:00', allDay: false },
        { start_date_time: '2026-04-08T09:00:00', end_date_time: '2026-04-08T10:00:00' },
      ),
    ).toBe(false);
  });
});
