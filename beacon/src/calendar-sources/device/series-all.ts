/**
 * Scope `all` helpers for device calendars.
 *
 * Plugin facts (ebarooni Capacitor Calendar):
 * - EventSpan is only THIS_EVENT (0) or THIS_AND_FUTURE_EVENTS (1).
 * - iOS maps those to EKSpan.thisEvent / EKSpan.futureEvents.
 * - Without instanceDate, findEvent returns event(withIdentifier:) — the first
 *   occurrence / series template. Saving or deleting that with .thisEvent only
 *   affects the first occurrence; .futureEvents on that master covers the
 *   whole series (there is no past-only span).
 * - Android modifyEvent ignores span and updates the Events row by id; pass
 *   masterId. Delete with THIS_AND_FUTURE and no instanceDate removes the
 *   whole series.
 * - Both platforms expose seriesStartDate on listed events for delta math.
 */

export const SERIES_ALL_SPAN = 1 as const; // EventSpan.THIS_AND_FUTURE_EVENTS

export function canOfferSeriesAllScope(opts: {
  timesChanged: boolean;
  seriesStartMs?: number;
}): boolean {
  if (!opts.timesChanged) return true;
  return typeof opts.seriesStartMs === 'number' && Number.isFinite(opts.seriesStartMs);
}

/**
 * Shift the series master by the same start delta the user applied to the
 * edited occurrence, and adopt the new duration. Avoids re-anchoring DTSTART
 * to the occurrence's calendar day.
 */
export function masterTimesForSeriesAllEdit(opts: {
  seriesStartMs: number;
  instanceStartMs: number;
  newStartMs: number;
  newEndMs: number;
  allDay: boolean;
}): { startMs: number; endMs: number; allDay: boolean } {
  if (!Number.isFinite(opts.seriesStartMs) || !Number.isFinite(opts.instanceStartMs)) {
    throw new Error('series_start_required_for_all_time_edit');
  }
  if (!Number.isFinite(opts.newStartMs) || !Number.isFinite(opts.newEndMs)) {
    throw new Error('Invalid event times');
  }
  if (opts.newEndMs <= opts.newStartMs) {
    throw new Error('Invalid event times');
  }
  const durationMs = opts.newEndMs - opts.newStartMs;
  const startDeltaMs = opts.newStartMs - opts.instanceStartMs;
  const startMs = opts.seriesStartMs + startDeltaMs;
  return {
    startMs,
    endMs: startMs + durationMs,
    allDay: opts.allDay,
  };
}

/** True when the mutation's wall times differ from the occurrence shown in the modal. */
export function occurrenceTimesChanged(
  original: { start: string; end: string; allDay: boolean },
  next: {
    start_date?: string;
    end_date?: string;
    start_date_time?: string;
    end_date_time?: string;
  },
): boolean {
  if (original.allDay) {
    const nextStart = next.start_date;
    const nextEnd = next.end_date || next.start_date;
    if (!nextStart) return true; // switched away from all-day
    return nextStart !== original.start || nextEnd !== original.end;
  }
  if (next.start_date && !next.start_date_time) return true; // switched to all-day
  return (
    (next.start_date_time || '') !== original.start
    || (next.end_date_time || '') !== original.end
  );
}
