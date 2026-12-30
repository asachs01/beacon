/**
 * Apply Beacon mutations to a CalDAV calendar object without dropping
 * VTIMEZONE, VALARM, or unrelated VEVENTs.
 */

import type { EventMutationInput, EventMutationOptions } from '../../types';
import { applySeriesAllTimes, untilBeforeInstance } from '../series-edit';
import { parseVEvents, serializeVEvent } from './ics';

function unfold(ics: string): string {
  return ics.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function splitEvents(ics: string): { preamble: string; events: string[]; postamble: string } {
  const text = unfold(ics);
  const start = text.indexOf('BEGIN:VEVENT');
  const endCal = text.lastIndexOf('END:VCALENDAR');
  if (start < 0) {
    return { preamble: text, events: [], postamble: '' };
  }
  const preamble = text.slice(0, start);
  const body = endCal >= 0 ? text.slice(start, endCal) : text.slice(start);
  const postamble = endCal >= 0 ? text.slice(endCal) : 'END:VCALENDAR\n';
  const events: string[] = [];
  const re = /BEGIN:VEVENT[\s\S]*?END:VEVENT/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) events.push(m[0]);
  return { preamble, events, postamble };
}

function eventUid(block: string): string | null {
  const m = block.match(/^UID:(.*)$/m);
  return m ? m[1].trim() : null;
}

function eventRecurrenceId(block: string): string | null {
  const m = block.match(/^RECURRENCE-ID[^:]*:(.*)$/m);
  return m ? m[1].trim() : null;
}

function replaceProp(block: string, name: string, line: string | null): string {
  const re = new RegExp(`^${name}(?:;[^:]*)?:.*$`, 'm');
  if (line === null) return block.replace(re, '').replace(/\n{2,}/g, '\n');
  if (re.test(block)) return block.replace(re, line);
  return block.replace(/END:VEVENT/, `${line}\nEND:VEVENT`);
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function icsDateTimeFromLocal(iso: string): string {
  const ms = Date.parse(iso);
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

function applyFields(block: string, data: EventMutationInput): string {
  let next = block;
  if (data.summary !== undefined) next = replaceProp(next, 'SUMMARY', `SUMMARY:${data.summary.trim() || 'Event'}`);
  if (data.description !== undefined) {
    next = replaceProp(next, 'DESCRIPTION', data.description ? `DESCRIPTION:${data.description}` : null);
  }
  if (data.location !== undefined) {
    next = replaceProp(next, 'LOCATION', data.location ? `LOCATION:${data.location}` : null);
  }
  if (data.start_date) {
    const end = data.end_date || data.start_date;
    next = replaceProp(next, 'DTSTART', `DTSTART;VALUE=DATE:${data.start_date.replace(/-/g, '')}`);
    next = replaceProp(next, 'DTEND', `DTEND;VALUE=DATE:${end.replace(/-/g, '')}`);
  } else if (data.start_date_time) {
    next = replaceProp(next, 'DTSTART', `DTSTART:${icsDateTimeFromLocal(data.start_date_time)}`);
    next = replaceProp(next, 'DTEND', `DTEND:${icsDateTimeFromLocal(data.end_date_time || data.start_date_time)}`);
  }
  if (data.rrule) next = replaceProp(next, 'RRULE', `RRULE:${data.rrule}`);
  else if (data.recurrence && data.recurrence !== 'none') {
    let rrule = `FREQ=${data.recurrence.toUpperCase()}`;
    if (data.recurrenceEnd) rrule += `;UNTIL=${data.recurrenceEnd.replace(/-/g, '')}T235959Z`;
    next = replaceProp(next, 'RRULE', `RRULE:${rrule}`);
  }
  const seq = next.match(/^SEQUENCE:(\d+)/m);
  const nextSeq = seq ? Number(seq[1]) + 1 : 1;
  next = replaceProp(next, 'SEQUENCE', `SEQUENCE:${nextSeq}`);
  return next;
}

function recurrenceIdFromInstance(instanceStartMs: number, allDay: boolean): string {
  const d = new Date(instanceStartMs);
  if (allDay) {
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  }
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

function joinCalendar(parts: { preamble: string; events: string[]; postamble: string }): string {
  const body = parts.events.map((e) => e.trim()).join('\n');
  return `${parts.preamble}${body}\n${parts.postamble}`.replace(/\n/g, '\r\n');
}

function addExdate(master: string, instanceStartMs: number, allDay: boolean): string {
  const stamp = recurrenceIdFromInstance(instanceStartMs, allDay);
  const line = allDay ? `EXDATE;VALUE=DATE:${stamp}` : `EXDATE:${stamp}`;
  if (master.includes(line)) return master;
  return master.replace(/END:VEVENT/, `${line}\nEND:VEVENT`);
}

function withUntil(master: string, instanceStartMs: number): string {
  const until = untilBeforeInstance(instanceStartMs);
  const m = master.match(/^RRULE:(.*)$/m);
  if (!m) return master;
  const cleaned = m[1]
    .split(';')
    .filter((p) => !p.toUpperCase().startsWith('UNTIL=') && !p.toUpperCase().startsWith('COUNT='))
    .join(';');
  return replaceProp(master, 'RRULE', `RRULE:${cleaned};UNTIL=${until}`);
}

export function applyIcsMutation(
  ics: string,
  opts: {
    uid: string;
    data?: EventMutationInput;
    options?: EventMutationOptions;
    delete?: boolean;
  },
): string {
  const parts = splitEvents(ics);
  const scope = opts.options?.scope;
  const instanceStartMs = opts.options?.instanceStartMs;
  const masters = parts.events.filter((e) => eventUid(e) === opts.uid && !eventRecurrenceId(e));
  const master = masters[0] || parts.events.find((e) => eventUid(e) === opts.uid);
  if (!master) throw new Error('icloud_event_missing');
  const parsedMaster = parseVEvents(`BEGIN:VCALENDAR\n${master}\nEND:VCALENDAR`)[0];
  const allDay = !!parsedMaster?.allDay;
  const others = parts.events.filter((e) => e !== master && !(eventUid(e) === opts.uid && scope === 'all'));

  if (opts.delete) {
    if (!scope || scope === 'all' || !parsedMaster?.rrule) {
      return joinCalendar({ ...parts, events: parts.events.filter((e) => eventUid(e) !== opts.uid) });
    }
    if (typeof instanceStartMs !== 'number') throw new Error('instance_start_required');
    if (scope === 'this') {
      const nextMaster = addExdate(master, instanceStartMs, allDay);
      const kept = parts.events
        .filter((e) => !(eventUid(e) === opts.uid && eventRecurrenceId(e) && recurrenceMatches(eventRecurrenceId(e)!, instanceStartMs, allDay)))
        .map((e) => (e === master ? nextMaster : e));
      return joinCalendar({ ...parts, events: kept });
    }
    // thisAndFuture
    const seriesStart = parsedMaster ? Date.parse(parsedMaster.allDay ? `${parsedMaster.start}T00:00:00` : parsedMaster.start) : instanceStartMs;
    if (instanceStartMs <= seriesStart + 1000) {
      return joinCalendar({ ...parts, events: parts.events.filter((e) => eventUid(e) !== opts.uid) });
    }
    const nextMaster = withUntil(master, instanceStartMs);
    const kept = parts.events
      .filter((e) => {
        if (eventUid(e) !== opts.uid) return true;
        const rid = eventRecurrenceId(e);
        if (!rid) return true;
        return !recurrenceOnOrAfter(rid, instanceStartMs, allDay);
      })
      .map((e) => (e === master ? nextMaster : e));
    return joinCalendar({ ...parts, events: kept });
  }

  const data = opts.data;
  if (!data) throw new Error('icloud_mutation_missing');

  if (!scope || !parsedMaster?.rrule) {
    const nextMaster = applyFields(master, data);
    return joinCalendar({
      ...parts,
      events: parts.events.map((e) => (e === master ? nextMaster : e)),
    });
  }

  if (scope === 'all') {
    const shifted = applySeriesAllTimes(data, opts.options || {});
    const nextMaster = applyFields(master, shifted);
    return joinCalendar({
      ...parts,
      events: parts.events.map((e) => (e === master ? nextMaster : e)),
    });
  }

  if (typeof instanceStartMs !== 'number') throw new Error('instance_start_required');

  if (scope === 'this') {
    const rid = recurrenceIdFromInstance(instanceStartMs, allDay);
    const exception = serializeVEvent({ uid: opts.uid, data })
      .split('BEGIN:VEVENT')[1]
      ?.split('END:VEVENT')[0];
    if (!exception) throw new Error('icloud_exception_failed');
    const block = `BEGIN:VEVENT${exception}RECURRENCE-ID:${rid}\nEND:VEVENT`;
    const withoutOld = parts.events.filter(
      (e) => !(eventUid(e) === opts.uid && eventRecurrenceId(e) && recurrenceMatches(eventRecurrenceId(e)!, instanceStartMs, allDay)),
    );
    return joinCalendar({ ...parts, events: [...withoutOld, block] });
  }

  // thisAndFuture: end the old series, write a new master for the future slice.
  const seriesStart = Date.parse(parsedMaster.allDay ? `${parsedMaster.start}T00:00:00` : parsedMaster.start);
  if (instanceStartMs <= seriesStart + 1000) {
    const shifted = applySeriesAllTimes(data, {
      ...opts.options,
      seriesStartMs: opts.options?.seriesStartMs ?? seriesStart,
    });
    const nextMaster = applyFields(master, shifted);
    return joinCalendar({ ...parts, events: parts.events.map((e) => (e === master ? nextMaster : e)) });
  }
  const ended = withUntil(master, instanceStartMs);
  const futureUid = `${opts.uid}-future-${instanceStartMs}`;
  const future = serializeVEvent({ uid: futureUid, data })
    .split('BEGIN:VEVENT')[1]
    ?.split('END:VEVENT')[0];
  if (!future) throw new Error('icloud_future_failed');
  const futureBlock = `BEGIN:VEVENT${future}END:VEVENT`;
  const kept = [
    ...others.filter((e) => eventUid(e) !== opts.uid || !eventRecurrenceId(e) || !recurrenceOnOrAfter(eventRecurrenceId(e)!, instanceStartMs, allDay)),
    ended,
    futureBlock,
  ];
  return joinCalendar({ ...parts, events: kept });
}

function recurrenceMatches(rid: string, instanceStartMs: number, allDay: boolean): boolean {
  const a = rid.replace(/[-:]/g, '');
  const b = recurrenceIdFromInstance(instanceStartMs, allDay).replace(/[-:]/g, '');
  return a.slice(0, allDay ? 8 : 15) === b.slice(0, allDay ? 8 : 15) || a.slice(0, 8) === b.slice(0, 8);
}

function recurrenceOnOrAfter(rid: string, instanceStartMs: number, allDay: boolean): boolean {
  const key = rid.replace(/[-:]/g, '');
  if (allDay || key.length === 8) {
    const d = new Date(instanceStartMs);
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    return key.slice(0, 8) >= stamp;
  }
  const ms = Date.parse(
    `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}T${key.slice(9, 11) || '00'}:${key.slice(11, 13) || '00'}:${key.slice(13, 15) || '00'}${rid.endsWith('Z') ? 'Z' : ''}`,
  );
  return Number.isFinite(ms) ? ms >= instanceStartMs - 1000 : false;
}
