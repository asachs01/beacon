/**
 * Minimal iCalendar parse/serialize for iCloud CalDAV VEVENTs.
 * Recurring series stay as RRULE; listings expand via calendar-query.
 */

import { format } from 'date-fns';
import type { CalendarEvent, RecurrenceFrequency } from '../../../types';
import type { EventMutationInput } from '../../types';

export interface ParsedIcsEvent {
  uid: string;
  summary: string;
  description?: string;
  location?: string;
  start: string;
  end: string;
  allDay: boolean;
  rrule?: string;
  recurrence?: RecurrenceFrequency;
  recurrenceEnd?: string;
  recurrenceId?: string;
  exdates?: string[];
  sequence?: number;
}

function unfold(ics: string): string {
  return ics.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
}

function unescapeIcs(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function escapeIcs(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function parseProp(line: string): Prop | null {
  const colon = line.indexOf(':');
  if (colon < 0) return null;
  const left = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = left.split(';');
  const name = (parts[0] || '').toUpperCase();
  const params: Record<string, string> = {};
  for (const part of parts.slice(1)) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name, params, value };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLocal(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function parseIcsDate(prop: Prop): { iso: string; allDay: boolean; ms: number } {
  const raw = prop.value.trim();
  const allDay = prop.params.VALUE === 'DATE' || /^\d{8}$/.test(raw);
  if (allDay) {
    const y = raw.slice(0, 4);
    const m = raw.slice(4, 6);
    const d = raw.slice(6, 8);
    const iso = `${y}-${m}-${d}`;
    return { iso, allDay: true, ms: Date.parse(`${iso}T00:00:00`) };
  }
  const y = Number(raw.slice(0, 4));
  const mo = Number(raw.slice(4, 6));
  const da = Number(raw.slice(6, 8));
  const hh = Number(raw.slice(9, 11) || 0);
  const mm = Number(raw.slice(11, 13) || 0);
  const ss = Number(raw.slice(13, 15) || 0);
  if (raw.endsWith('Z')) {
    const ms = Date.UTC(y, mo - 1, da, hh, mm, ss);
    return { iso: formatLocal(ms), allDay: false, ms };
  }
  const tzid = prop.params.TZID;
  if (tzid) {
    const ms = wallTimeInZoneToUtcMs(y, mo, da, hh, mm, ss, tzid);
    return { iso: formatLocal(ms), allDay: false, ms };
  }
  const ms = new Date(y, mo - 1, da, hh, mm, ss).getTime();
  return { iso: formatLocal(ms), allDay: false, ms };
}

/** Convert a civil time in `timeZone` to UTC epoch ms. */
export function wallTimeInZoneToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): number {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date(utcGuess)).map((p) => [p.type, p.value]));
  const asIfUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return utcGuess - (asIfUtc - utcGuess);
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00`);
  d.setDate(d.getDate() + days);
  return format(d, 'yyyy-MM-dd');
}

function parseRrule(rrule: string): { recurrence?: RecurrenceFrequency; recurrenceEnd?: string } {
  const map: Record<string, string> = {};
  for (const part of rrule.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    map[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  const freq = (map.FREQ || '').toLowerCase();
  const recurrence = freq === 'daily' || freq === 'weekly' || freq === 'monthly' ? freq : undefined;
  let recurrenceEnd: string | undefined;
  if (map.UNTIL) {
    const u = map.UNTIL;
    recurrenceEnd = `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`;
  }
  return { recurrence, recurrenceEnd };
}

export function parseVEvents(ics: string): ParsedIcsEvent[] {
  const text = unfold(ics.replace(/\r\n/g, '\n'));
  const blocks = text.split('BEGIN:VEVENT');
  const out: ParsedIcsEvent[] = [];
  for (const block of blocks.slice(1)) {
    const body = block.split('END:VEVENT')[0] || '';
    const props = body.split('\n').map((l) => parseProp(l.trim())).filter((p): p is Prop => !!p);
    const get = (name: string) => props.find((p) => p.name === name);
    const uid = get('UID')?.value;
    const dtstart = get('DTSTART');
    if (!uid || !dtstart) continue;
    const start = parseIcsDate(dtstart);
    const dtend = get('DTEND');
    let endIso: string;
    let allDay = start.allDay;
    if (dtend) {
      const end = parseIcsDate(dtend);
      allDay = start.allDay || end.allDay;
      endIso = end.allDay ? end.iso : end.iso;
    } else if (start.allDay) {
      endIso = addDaysIso(start.iso, 1);
    } else {
      endIso = formatLocal(start.ms + 60 * 60 * 1000);
    }
    const rrule = get('RRULE')?.value;
    const parsedRule = rrule ? parseRrule(rrule) : {};
    const exdates = props
      .filter((p) => p.name === 'EXDATE')
      .flatMap((p) => p.value.split(',').map((v) => v.trim()).filter(Boolean));
    out.push({
      uid,
      summary: unescapeIcs(get('SUMMARY')?.value || '(No title)'),
      description: get('DESCRIPTION') ? unescapeIcs(get('DESCRIPTION')!.value) : undefined,
      location: get('LOCATION') ? unescapeIcs(get('LOCATION')!.value) : undefined,
      start: start.iso,
      end: endIso,
      allDay,
      rrule,
      recurrence: parsedRule.recurrence,
      recurrenceEnd: parsedRule.recurrenceEnd,
      recurrenceId: get('RECURRENCE-ID')?.value,
      exdates: exdates.length ? exdates : undefined,
      sequence: get('SEQUENCE') ? Number(get('SEQUENCE')!.value) : undefined,
    });
  }
  return out;
}

function icsUtcStamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function toIcsDateTime(isoLocal: string): string {
  const ms = Date.parse(isoLocal);
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function toIcsDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

export function serializeVEvent(opts: {
  uid: string;
  data: EventMutationInput;
  sequence?: number;
}): string {
  const data = opts.data;
  const allDay = !!data.start_date;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Beacon//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${opts.uid}`,
    `DTSTAMP:${icsUtcStamp()}`,
    `SEQUENCE:${opts.sequence ?? 0}`,
    `SUMMARY:${escapeIcs(data.summary?.trim() || 'Event')}`,
  ];
  if (allDay) {
    const start = data.start_date!;
    let end = data.end_date || start;
    if (end <= start) end = addDaysIso(start, 1);
    lines.push(`DTSTART;VALUE=DATE:${toIcsDate(start)}`);
    lines.push(`DTEND;VALUE=DATE:${toIcsDate(end)}`);
  } else {
    lines.push(`DTSTART:${toIcsDateTime(data.start_date_time || '')}`);
    lines.push(`DTEND:${toIcsDateTime(data.end_date_time || '')}`);
  }
  if (data.description) lines.push(`DESCRIPTION:${escapeIcs(data.description)}`);
  if (data.location) lines.push(`LOCATION:${escapeIcs(data.location)}`);
  const rec = data.recurrence && data.recurrence !== 'none' ? data.recurrence : undefined;
  if (data.rrule) {
    lines.push(`RRULE:${data.rrule}`);
  } else if (rec) {
    let rrule = `FREQ=${rec.toUpperCase()}`;
    if (data.recurrenceEnd) rrule += `;UNTIL=${data.recurrenceEnd.replace(/-/g, '')}T235959Z`;
    lines.push(`RRULE:${rrule}`);
  }
  lines.push('END:VEVENT', 'END:VCALENDAR', '');
  return lines.join('\r\n');
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

function rruleMap(rrule: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const part of rrule.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    map[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  return map;
}

function parseUntilMs(until: string): number {
  if (/^\d{8}$/.test(until)) {
    return Date.parse(`${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}T23:59:59`);
  }
  const y = until.slice(0, 4);
  const mo = until.slice(4, 6);
  const d = until.slice(6, 8);
  const hh = until.slice(9, 11) || '00';
  const mm = until.slice(11, 13) || '00';
  const ss = until.slice(13, 15) || '00';
  if (until.endsWith('Z')) return Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss));
  return Date.parse(`${y}-${mo}-${d}T${hh}:${mm}:${ss}`);
}

function eventStartMs(ev: ParsedIcsEvent): number {
  return ev.allDay ? Date.parse(`${ev.start}T00:00:00`) : Date.parse(ev.start);
}

function eventEndMs(ev: ParsedIcsEvent): number {
  return ev.allDay ? Date.parse(`${ev.end}T00:00:00`) : Date.parse(ev.end);
}

function overlaps(startMs: number, endMs: number, range: { start: Date; end: Date }): boolean {
  return startMs < range.end.getTime() && endMs > range.start.getTime();
}

function addMonths(ms: number, months: number): number {
  const d = new Date(ms);
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() !== day) d.setDate(0);
  return d.getTime();
}

function occurrenceStarts(master: ParsedIcsEvent, range: { start: Date; end: Date }): number[] {
  if (!master.rrule) return [eventStartMs(master)];
  const map = rruleMap(master.rrule);
  const freq = (map.FREQ || '').toUpperCase();
  const interval = Math.max(1, Number(map.INTERVAL || 1) || 1);
  const count = map.COUNT ? Number(map.COUNT) : undefined;
  const untilMs = map.UNTIL ? parseUntilMs(map.UNTIL) : undefined;
  const byday = (map.BYDAY || '')
    .split(',')
    .map((d) => d.replace(/^[+-]?\d+/, '').toUpperCase())
    .filter((d): d is typeof WEEKDAYS[number] => (WEEKDAYS as readonly string[]).includes(d));
  const duration = eventEndMs(master) - eventStartMs(master);
  const origin = eventStartMs(master);
  const starts: number[] = [];
  let emitted = 0;
  const max = 800;

  const push = (ms: number) => {
    if (untilMs !== undefined && ms > untilMs) return false;
    if (count !== undefined && emitted >= count) return false;
    emitted += 1;
    if (overlaps(ms, ms + Math.max(duration, 1), range) || (ms >= range.start.getTime() && ms < range.end.getTime())) {
      starts.push(ms);
    }
    return ms < range.end.getTime() + 8 * 24 * 60 * 60 * 1000;
  };

  if (freq === 'WEEKLY' && byday.length) {
    const originDate = new Date(origin);
    const weekStart = new Date(originDate);
    weekStart.setDate(weekStart.getDate() - weekStart.getDay());
    weekStart.setHours(originDate.getHours(), originDate.getMinutes(), originDate.getSeconds(), 0);
    for (let week = 0; week < max; week += interval) {
      for (const day of byday) {
        const occ = new Date(weekStart);
        occ.setDate(weekStart.getDate() + week * 7 + WEEKDAYS.indexOf(day));
        const ms = occ.getTime();
        if (ms < origin) continue;
        if (!push(ms)) return starts;
      }
      if (weekStart.getTime() + week * 7 * 86400000 > range.end.getTime() + 14 * 86400000) break;
    }
    return starts;
  }

  for (let i = 0; i < max; i++) {
    let ms = origin;
    if (freq === 'DAILY') ms = origin + i * interval * 86400000;
    else if (freq === 'WEEKLY') ms = origin + i * interval * 7 * 86400000;
    else if (freq === 'MONTHLY') ms = addMonths(origin, i * interval);
    else return i === 0 ? [origin] : starts;
    if (!push(ms)) break;
  }
  return starts;
}

function shiftEvent(master: ParsedIcsEvent, startMs: number): ParsedIcsEvent {
  const duration = eventEndMs(master) - eventStartMs(master);
  const endMs = startMs + duration;
  if (master.allDay) {
    return {
      ...master,
      start: formatLocalDateSafe(startMs),
      end: formatLocalDateSafe(endMs),
      recurrenceId: master.start.replace(/-/g, ''),
    };
  }
  return {
    ...master,
    start: formatLocalSafe(startMs),
    end: formatLocalSafe(endMs),
    recurrenceId: master.start,
  };
}

function formatLocalSafe(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function formatLocalDateSafe(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function recurrenceKey(value: string, allDay: boolean): string {
  const raw = value.trim();
  if (allDay || /^\d{8}$/.test(raw)) return raw.replace(/[-:]/g, '').slice(0, 8);
  return raw.replace(/[-:]/g, '').slice(0, 15);
}

/**
 * Expand RRULE masters into instances in `range`. Already-expanded rows
 * (RECURRENCE-ID, no RRULE) pass through. Exceptions replace generated instances.
 */
export function expandParsedEvents<T extends ParsedIcsEvent>(
  events: T[],
  range: { start: Date; end: Date },
): Array<T & { seriesStartMs?: number }> {
  const byUid = new Map<string, T[]>();
  for (const ev of events) {
    const list = byUid.get(ev.uid) || [];
    list.push(ev);
    byUid.set(ev.uid, list);
  }
  const out: Array<T & { seriesStartMs?: number }> = [];
  for (const group of byUid.values()) {
    const master = group.find((e) => e.rrule && !e.recurrenceId) || group.find((e) => !e.recurrenceId);
    const exceptions = group.filter((e) => !!e.recurrenceId);
    const alreadyExpanded = !master?.rrule && exceptions.length > 0;
    if (alreadyExpanded || !master?.rrule) {
      for (const ev of group) {
        const startMs = eventStartMs(ev);
        const endMs = eventEndMs(ev);
        if (overlaps(startMs, endMs, range)) {
          out.push({ ...ev, seriesStartMs: master ? eventStartMs(master) : startMs });
        }
      }
      continue;
    }
    const seriesStartMs = eventStartMs(master);
    const ex = new Set((master.exdates || []).map((v) => recurrenceKey(v, master.allDay)));
    const exceptionByKey = new Map(exceptions.map((e) => [recurrenceKey(e.recurrenceId || '', master.allDay), e]));
    for (const startMs of occurrenceStarts(master, range)) {
      const probe = shiftEvent(master, startMs);
      const key = recurrenceKey(probe.recurrenceId || '', master.allDay);
      if (ex.has(key)) continue;
      const override = exceptionByKey.get(key);
      const row = override || probe;
      if (overlaps(eventStartMs(row), eventEndMs(row), range)) {
        out.push({ ...row, seriesStartMs } as T & { seriesStartMs?: number });
      }
    }
  }
  return out;
}

export function parsedToBeaconEvent(
  parsed: ParsedIcsEvent,
  calendar: { id: string; name: string; color: string; readOnly: boolean },
  href: string,
  etag?: string,
): CalendarEvent & { caldavHref: string; caldavEtag?: string } {
  const instanceStartMs = parsed.allDay
    ? Date.parse(`${parsed.start}T00:00:00`)
    : Date.parse(parsed.start);
  return {
    id: `icloud-ev:${parsed.uid}:${instanceStartMs}`,
    title: parsed.summary,
    start: parsed.start,
    end: parsed.end,
    allDay: parsed.allDay,
    description: parsed.description,
    location: parsed.location,
    calendarId: calendar.id,
    calendarName: calendar.name,
    color: calendar.color,
    hasStableId: true,
    sourceKind: 'icloud',
    readOnly: calendar.readOnly,
    externalEventId: parsed.uid,
    instanceStartMs,
    isPartOfSeries: !!parsed.rrule || !!parsed.recurrenceId,
    seriesMasterId: parsed.uid,
    seriesStartMs: (parsed as ParsedIcsEvent & { seriesStartMs?: number }).seriesStartMs
      ?? (parsed.allDay ? Date.parse(`${parsed.start}T00:00:00`) : Date.parse(parsed.start)),
    recurrence: parsed.recurrence,
    recurrenceEnd: parsed.recurrenceEnd,
    caldavHref: href,
    caldavEtag: etag,
  };
}
