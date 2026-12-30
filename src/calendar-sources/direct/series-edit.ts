/**
 * Series-all time math for remote calendars (Google / Microsoft / iCloud).
 * Same rule as device calendars: shift the master by the occurrence delta
 * so a mid-series time edit does not re-anchor DTSTART to that day.
 */

import { masterTimesForSeriesAllEdit } from '../device/series-all';
import type { EventMutationInput, EventMutationOptions } from '../types';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatLocalDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function mutationStartEndMs(data: EventMutationInput): { startMs: number; endMs: number; allDay: boolean } {
  if (data.start_date) {
    const startMs = Date.parse(`${data.start_date}T00:00:00`);
    const endDate = data.end_date || data.start_date;
    return { startMs, endMs: Date.parse(`${endDate}T00:00:00`), allDay: true };
  }
  return {
    startMs: Date.parse(data.start_date_time || ''),
    endMs: Date.parse(data.end_date_time || ''),
    allDay: false,
  };
}

export function applySeriesAllTimes(
  data: EventMutationInput,
  options: EventMutationOptions,
): EventMutationInput {
  const instanceStartMs = options.instanceStartMs;
  const seriesStartMs = options.seriesStartMs;
  if (typeof instanceStartMs !== 'number' || !Number.isFinite(instanceStartMs)) {
    throw new Error('instance_start_required_for_series_all');
  }
  if (typeof seriesStartMs !== 'number' || !Number.isFinite(seriesStartMs)) {
    throw new Error('series_start_required_for_all_time_edit');
  }
  const times = mutationStartEndMs(data);
  const master = masterTimesForSeriesAllEdit({
    seriesStartMs,
    instanceStartMs,
    newStartMs: times.startMs,
    newEndMs: times.endMs,
    allDay: times.allDay,
  });
  if (master.allDay) {
    return {
      ...data,
      start_date: formatLocalDate(master.startMs),
      end_date: formatLocalDate(master.endMs),
      start_date_time: undefined,
      end_date_time: undefined,
    };
  }
  return {
    ...data,
    start_date_time: formatLocalDateTime(master.startMs),
    end_date_time: formatLocalDateTime(master.endMs),
    start_date: undefined,
    end_date: undefined,
  };
}

/** Instant just before this occurrence, for UNTIL / series split. */
export function untilBeforeInstance(instanceStartMs: number): string {
  return new Date(instanceStartMs - 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function untilDateBeforeInstance(instanceStartMs: number): string {
  const d = new Date(instanceStartMs);
  d.setDate(d.getDate() - 1);
  return formatLocalDate(d.getTime());
}
