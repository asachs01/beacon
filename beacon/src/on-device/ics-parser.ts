import type { CalendarEvent } from '../types';

export interface ParseIcsOptions {
  rangeStart?: Date;
  rangeEnd?: Date;
  calendarId?: string;
  calendarName?: string;
  color?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

export function unfoldIcsLines(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const raw = normalized.split('\n');
  const lines: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }
  return lines;
}

function unescapeIcs(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function splitParams(namePart: string): { name: string; params: Record<string, string> } {
  const parts = namePart.split(';');
  const name = (parts[0] || '').toUpperCase();
  const params: Record<string, string> = {};
  for (let i = 1; i < parts.length; i++) {
    const eq = parts[i].indexOf('=');
    if (eq === -1) continue;
    params[parts[i].slice(0, eq).toUpperCase()] = parts[i].slice(eq + 1);
  }
  return { name, params };
}

export interface ParsedIcsDate {
  date: Date;
  allDay: boolean;
  /** YYYY-MM-DD for all-day, otherwise ISO datetime */
  value: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toDateOnly(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseBasicDate(raw: string): Date | null {
  // YYYYMMDD
  if (/^\d{8}$/.test(raw)) {
    const y = Number(raw.slice(0, 4));
    const m = Number(raw.slice(4, 6)) - 1;
    const d = Number(raw.slice(6, 8));
    return new Date(y, m, d);
  }
  // YYYYMMDDTHHMMSS or YYYYMMDDTHHMMSSZ
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(raw);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hh = Number(m[4]);
  const mm = Number(m[5]);
  const ss = Number(m[6]);
  if (m[7]) {
    return new Date(Date.UTC(y, mo, day, hh, mm, ss));
  }
  return new Date(y, mo, day, hh, mm, ss);
}

export function parseIcsDate(raw: string, params: Record<string, string> = {}): ParsedIcsDate | null {
  const value = raw.trim();
  if (!value) return null;
  const allDay = (params.VALUE || '').toUpperCase() === 'DATE' || /^\d{8}$/.test(value);
  const date = parseBasicDate(value);
  if (!date || Number.isNaN(date.getTime())) return null;
  if (allDay) {
    return { date, allDay: true, value: toDateOnly(date) };
  }
  return { date, allDay: false, value: date.toISOString() };
}

interface RawEvent {
  uid: string;
  summary: string;
  description?: string;
  location?: string;
  dtstart: ParsedIcsDate;
  dtend: ParsedIcsDate;
  rrule?: string;
  exdates: string[];
}

function parseDurationMs(value: string): number | null {
  // P[n]D or PT[n]H[n]M[n]S — common subset
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(value.trim());
  if (!m) return null;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  return ((days * 24 + hours) * 60 + mins) * 60 * 1000 + secs * 1000;
}

function parseVevenents(lines: string[]): RawEvent[] {
  const events: RawEvent[] = [];
  let current: Partial<RawEvent> & { fields: Record<string, { params: Record<string, string>; value: string }> } | null = null;
  /** Depth of nested components inside the current VEVENT (VALARM, etc.). */
  let nestedDepth = 0;

  const flush = () => {
    if (!current) return;
    const startRaw = current.fields.DTSTART;
    if (!startRaw) {
      current = null;
      nestedDepth = 0;
      return;
    }
    const dtstart = parseIcsDate(startRaw.value, startRaw.params);
    if (!dtstart) {
      current = null;
      nestedDepth = 0;
      return;
    }
    let dtend: ParsedIcsDate | null = null;
    const endRaw = current.fields.DTEND;
    if (endRaw) {
      dtend = parseIcsDate(endRaw.value, endRaw.params);
    } else if (current.fields.DURATION) {
      const ms = parseDurationMs(current.fields.DURATION.value);
      if (ms !== null) {
        const endDate = new Date(dtstart.date.getTime() + ms);
        dtend = dtstart.allDay
          ? { date: endDate, allDay: true, value: toDateOnly(endDate) }
          : { date: endDate, allDay: false, value: endDate.toISOString() };
      }
    }
    if (!dtend) {
      // Default: all-day = next day; timed = 1 hour
      const endDate = new Date(dtstart.date.getTime() + (dtstart.allDay ? DAY_MS : 60 * 60 * 1000));
      dtend = dtstart.allDay
        ? { date: endDate, allDay: true, value: toDateOnly(endDate) }
        : { date: endDate, allDay: false, value: endDate.toISOString() };
    }

    const uid = current.fields.UID?.value || `anon-${events.length}-${dtstart.value}`;
    events.push({
      uid: unescapeIcs(uid),
      summary: unescapeIcs(current.fields.SUMMARY?.value || '(No title)'),
      description: current.fields.DESCRIPTION ? unescapeIcs(current.fields.DESCRIPTION.value) : undefined,
      location: current.fields.LOCATION ? unescapeIcs(current.fields.LOCATION.value) : undefined,
      dtstart,
      dtend,
      rrule: current.fields.RRULE?.value,
      exdates: current.exdates || [],
    });
    current = null;
    nestedDepth = 0;
  };

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      current = { fields: {}, exdates: [] };
      nestedDepth = 0;
      continue;
    }
    if (upper === 'END:VEVENT') {
      flush();
      continue;
    }
    if (!current) continue;
    // Ignore nested components (VALARM, etc.) so their SUMMARY/DESCRIPTION/DURATION
    // never overwrite the parent VEVENT fields.
    if (upper.startsWith('BEGIN:')) {
      nestedDepth += 1;
      continue;
    }
    if (upper.startsWith('END:')) {
      nestedDepth = Math.max(0, nestedDepth - 1);
      continue;
    }
    if (nestedDepth > 0) continue;

    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const { name, params } = splitParams(line.slice(0, colon));
    const value = line.slice(colon + 1);
    if (name === 'EXDATE') {
      // May be comma-separated
      for (const part of value.split(',')) {
        const parsed = parseIcsDate(part.trim(), params);
        if (parsed) current.exdates!.push(parsed.allDay ? parsed.value : parsed.date.toISOString().slice(0, 10));
      }
      continue;
    }
    current.fields[name] = { params, value };
  }
  return events;
}

function parseRrule(rrule: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of rrule.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    out[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  return out;
}

function weekdayIndex(code: string): number {
  return WEEKDAYS.indexOf(code.toUpperCase() as typeof WEEKDAYS[number]);
}

function addMonths(date: Date, count: number): Date {
  const d = new Date(date.getTime());
  d.setMonth(d.getMonth() + count);
  return d;
}

function addYears(date: Date, count: number): Date {
  const d = new Date(date.getTime());
  d.setFullYear(d.getFullYear() + count);
  return d;
}

function occurrenceKey(d: Date, allDay: boolean): string {
  return allDay ? toDateOnly(d) : d.toISOString().slice(0, 10);
}

function expandRrule(
  event: RawEvent,
  rangeStart: Date,
  rangeEnd: Date,
): Array<{ start: Date; end: Date }> {
  if (!event.rrule) {
    return [{ start: event.dtstart.date, end: event.dtend.date }];
  }
  const rule = parseRrule(event.rrule);
  const freq = (rule.FREQ || '').toUpperCase();
  const interval = Math.max(1, Number(rule.INTERVAL || 1) || 1);
  const count = rule.COUNT ? Math.max(0, Number(rule.COUNT)) : null;
  let until: Date | null = null;
  if (rule.UNTIL) {
    const u = parseIcsDate(rule.UNTIL, rule.UNTIL.length === 8 ? { VALUE: 'DATE' } : {});
    until = u?.date ?? null;
  }
  const exset = new Set(event.exdates);
  const duration = event.dtend.date.getTime() - event.dtstart.date.getTime();
  const byday = (rule.BYDAY || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const results: Array<{ start: Date; end: Date }> = [];
  let emitted = 0;

  const pushIfInRange = (start: Date) => {
    if (until && start.getTime() > until.getTime()) return false;
    emitted += 1;
    const key = occurrenceKey(start, event.dtstart.allDay);
    const excluded = exset.has(key) || exset.has(toDateOnly(start));
    if (!excluded) {
      const end = new Date(start.getTime() + duration);
      if (end.getTime() >= rangeStart.getTime() && start.getTime() <= rangeEnd.getTime()) {
        results.push({ start, end });
      }
    }
    return count === null || emitted < count;
  };

  if (freq === 'DAILY') {
    let cursor = new Date(event.dtstart.date.getTime());
    while (cursor.getTime() <= rangeEnd.getTime() + duration) {
      if (until && cursor.getTime() > until.getTime()) break;
      if (!pushIfInRange(cursor)) break;
      if (count !== null && emitted >= count) break;
      cursor = new Date(cursor.getTime() + interval * DAY_MS);
      if (emitted > 5000) break;
    }
    return results;
  }

  if (freq === 'WEEKLY') {
    const days = byday.length
      ? byday.map((d) => weekdayIndex(d.replace(/^[+-]?\d+/, ''))).filter((i) => i >= 0)
      : [event.dtstart.date.getDay()];
    emitted = 0;
    let weekStart = new Date(event.dtstart.date.getTime());
    // Align to the week of DTSTART
    const startDow = weekStart.getDay();
    weekStart = new Date(weekStart.getTime() - startDow * DAY_MS);
    weekStart.setHours(event.dtstart.date.getHours(), event.dtstart.date.getMinutes(), event.dtstart.date.getSeconds(), 0);

    let weekIndex = 0;
    while (true) {
      const thisWeek = new Date(weekStart.getTime() + weekIndex * interval * 7 * DAY_MS);
      if (thisWeek.getTime() > rangeEnd.getTime() + 7 * DAY_MS) break;
      for (const dow of days) {
        const occ = new Date(thisWeek.getTime());
        occ.setDate(occ.getDate() + dow);
        occ.setHours(event.dtstart.date.getHours(), event.dtstart.date.getMinutes(), event.dtstart.date.getSeconds(), 0);
        if (occ.getTime() < event.dtstart.date.getTime() - 1000) continue;
        if (!pushIfInRange(occ)) return results;
        if (count !== null && emitted >= count) return results;
      }
      weekIndex += 1;
      if (weekIndex > 520) break;
    }
    return results;
  }

  if (freq === 'MONTHLY') {
    emitted = 0;
    let cursor = new Date(event.dtstart.date.getTime());
    let i = 0;
    while (i < 240) {
      let occ = new Date(cursor.getTime());
      if (byday.length === 1) {
        const token = byday[0];
        const ordMatch = /^([+-]?\d+)([A-Z]{2})$/i.exec(token);
        if (ordMatch) {
          const ord = Number(ordMatch[1]);
          const dow = weekdayIndex(ordMatch[2]);
          occ = nthWeekdayOfMonth(cursor.getFullYear(), cursor.getMonth(), dow, ord, event.dtstart.date);
        }
      }
      if (occ.getTime() >= event.dtstart.date.getTime() - 1000) {
        if (!pushIfInRange(occ)) break;
        if (count !== null && emitted >= count) break;
      }
      cursor = addMonths(event.dtstart.date, (i + 1) * interval);
      // preserve day-of-month when no BYDAY
      if (!byday.length) {
        cursor.setDate(event.dtstart.date.getDate());
        cursor.setHours(event.dtstart.date.getHours(), event.dtstart.date.getMinutes(), event.dtstart.date.getSeconds(), 0);
      }
      i += 1;
      if (cursor.getTime() > rangeEnd.getTime() + 32 * DAY_MS) break;
    }
    return results;
  }

  if (freq === 'YEARLY') {
    emitted = 0;
    let i = 0;
    while (i < 50) {
      const occ = addYears(event.dtstart.date, i * interval);
      if (!pushIfInRange(occ)) break;
      if (count !== null && emitted >= count) break;
      i += 1;
      if (occ.getTime() > rangeEnd.getTime()) break;
    }
    return results;
  }

  // Unknown FREQ — return the original only
  return [{ start: event.dtstart.date, end: event.dtend.date }];
}

function nthWeekdayOfMonth(
  year: number,
  month: number,
  dow: number,
  ordinal: number,
  timeSource: Date,
): Date {
  if (ordinal > 0) {
    const first = new Date(year, month, 1, timeSource.getHours(), timeSource.getMinutes(), timeSource.getSeconds());
    const offset = (dow - first.getDay() + 7) % 7;
    first.setDate(1 + offset + (ordinal - 1) * 7);
    return first;
  }
  // negative: from end of month
  const last = new Date(year, month + 1, 0, timeSource.getHours(), timeSource.getMinutes(), timeSource.getSeconds());
  const offset = (last.getDay() - dow + 7) % 7;
  last.setDate(last.getDate() - offset + (ordinal + 1) * 7);
  return last;
}

function formatOccurrence(start: Date, end: Date, allDay: boolean): { start: string; end: string } {
  if (allDay) {
    return { start: toDateOnly(start), end: toDateOnly(end) };
  }
  return { start: start.toISOString(), end: end.toISOString() };
}

/**
 * Parse an ICS document into Beacon CalendarEvent objects, expanding common
 * RRULE patterns within the requested range.
 */
export function parseIcs(icsText: string, options: ParseIcsOptions = {}): CalendarEvent[] {
  if (!icsText || typeof icsText !== 'string') return [];
  const lines = unfoldIcsLines(icsText);
  const rawEvents = parseVevenents(lines);
  const now = new Date();
  const rangeStart = options.rangeStart ?? new Date(now.getTime() - 365 * DAY_MS);
  const rangeEnd = options.rangeEnd ?? new Date(now.getTime() + 730 * DAY_MS);
  const calendarId = options.calendarId ?? 'ics';
  const calendarName = options.calendarName ?? 'Calendar';
  const color = options.color ?? '#6366f1';

  const out: CalendarEvent[] = [];
  for (const raw of rawEvents) {
    const occurrences = expandRrule(raw, rangeStart, rangeEnd);
    for (const occ of occurrences) {
      const { start, end } = formatOccurrence(occ.start, occ.end, raw.dtstart.allDay);
      // Skip single non-recurring outside range
      if (occ.end.getTime() < rangeStart.getTime() || occ.start.getTime() > rangeEnd.getTime()) continue;
      const id = raw.rrule
        ? `${raw.uid}::${raw.dtstart.allDay ? start : occ.start.toISOString()}`
        : raw.uid;
      const event: CalendarEvent = {
        id,
        calendarId,
        calendarName,
        title: raw.summary,
        start,
        end,
        allDay: raw.dtstart.allDay,
        color,
        hasStableId: true,
      };
      if (raw.description) event.description = raw.description;
      if (raw.location) event.location = raw.location;
      out.push(event);
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}
