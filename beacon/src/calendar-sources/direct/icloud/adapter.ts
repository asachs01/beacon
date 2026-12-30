import type { CalendarEvent } from '../../../types';
import type { CalendarSource, CalendarSourceInfo, EventMutationOptions } from '../../types';
import { nativeIdFromDirectCalendarId, toDirectCalendarId } from '../ids';
import { loadDirectCalendarSettings } from '../settings';
import { vaultGetAccountLabel } from '../vault';
import { getDirectCache, setDirectCache } from '../cache';
import {
  deleteICloudEvent,
  getICloudEvent,
  listICloudCalendars,
  listICloudEvents,
  putICloudEvent,
  putICloudRaw,
} from './client';
import { expandParsedEvents, parseVEvents, parsedToBeaconEvent } from './ics';
import { applyIcsMutation } from './mutate';

export const ICLOUD_SOURCE_ID = 'icloud';

function hrefId(href: string): string {
  return encodeURIComponent(href);
}

function hrefFromId(id: string): string {
  return decodeURIComponent(id);
}

function eventObjectHref(calendarHref: string, uid: string): string {
  return calendarHref.replace(/\/?$/, '/') + `${encodeURIComponent(uid)}.ics`;
}

export function createICloudCalendarSource(): CalendarSource {
  const meta = new Map<string, { href: string; etag?: string; calendarHref: string; uid: string }>();

  return {
    id: ICLOUD_SOURCE_ID,
    kind: 'icloud',

    async listCalendars(): Promise<CalendarSourceInfo[]> {
      const settings = await loadDirectCalendarSettings();
      if (!settings.icloud.connected) return [];
      const native = await listICloudCalendars();
      const selected = new Set(settings.icloud.selectedIds);
      const accountLabel = await vaultGetAccountLabel('icloud');
      const listed = native.map((cal) => ({
        id: toDirectCalendarId('icloud', hrefId(cal.href)),
        name: cal.name,
        color: settings.icloud.colorOverrides[cal.href] || cal.color,
        sourceKind: 'icloud' as const,
        readOnly: cal.readOnly,
        accountLabel,
      }));
      const visible = selected.size === 0 ? listed : listed.filter((c) => selected.has(hrefFromId(nativeIdFromDirectCalendarId(c.id) || '')));
      const cached = getDirectCache('icloud');
      setDirectCache('icloud', { calendars: visible, events: cached?.events || [] });
      return visible;
    },

    async listEvents(range): Promise<CalendarEvent[]> {
      const settings = await loadDirectCalendarSettings();
      if (!settings.icloud.connected) return [];
      const calendars = await this.listCalendars();
      const events: CalendarEvent[] = [];
      meta.clear();
      for (const cal of calendars) {
        const nativeId = nativeIdFromDirectCalendarId(cal.id);
        if (!nativeId) continue;
        const href = hrefFromId(nativeId);
        const rows = await listICloudEvents(href, range);
        const expanded = expandParsedEvents(rows, range);
        for (const row of expanded) {
          const mapped = parsedToBeaconEvent(row, {
            id: cal.id,
            name: cal.name,
            color: cal.color,
            readOnly: cal.readOnly,
          }, row.href, row.etag);
          meta.set(mapped.id, { href: row.href, etag: row.etag, calendarHref: href, uid: row.uid });
          events.push(mapped);
        }
      }
      setDirectCache('icloud', { calendars, events });
      return events.sort((a, b) => a.start.localeCompare(b.start));
    },

    async createEvent(calendarId, data) {
      const nativeId = nativeIdFromDirectCalendarId(calendarId);
      if (!nativeId) throw new Error('invalid_icloud_calendar');
      const href = hrefFromId(nativeId);
      const uid = crypto.randomUUID();
      await putICloudEvent({ calendarHref: href, uid, data, create: true });
    },

    async updateEvent(calendarId, eventId, data, options?: EventMutationOptions) {
      const nativeId = nativeIdFromDirectCalendarId(calendarId);
      if (!nativeId) throw new Error('invalid_icloud_calendar');
      const calendarHref = hrefFromId(nativeId);
      const known = meta.get(eventId);
      const uid = known?.uid || eventId.replace(/^icloud-ev:/, '').replace(/:\d+$/, '');
      const href = known?.href || eventObjectHref(calendarHref, uid);
      const current = await getICloudEvent(href);
      let mutationOptions = options;
      if (options?.scope === 'all' && (typeof options.seriesStartMs !== 'number' || !Number.isFinite(options.seriesStartMs))) {
        const master = parseVEvents(current.ics).find((row) => row.uid === uid && !row.recurrenceId);
        const seriesStartMs = master
          ? (master.allDay ? Date.parse(`${master.start}T00:00:00`) : Date.parse(master.start))
          : undefined;
        mutationOptions = { ...options, seriesStartMs };
      }
      const next = applyIcsMutation(current.ics, { uid, data, options: mutationOptions });
      await putICloudRaw({ href, ics: next, etag: current.etag || known?.etag });
    },

    async deleteEvent(calendarId, eventId, options?: EventMutationOptions) {
      const known = meta.get(eventId);
      const nativeId = nativeIdFromDirectCalendarId(calendarId);
      const uid = known?.uid || eventId.replace(/^icloud-ev:/, '').replace(/:\d+$/, '');
      const href = known?.href || (nativeId ? eventObjectHref(hrefFromId(nativeId), uid) : '');
      if (!href) throw new Error('icloud_event_not_loaded');
      if (!options?.scope || options.scope === 'all') {
        await deleteICloudEvent(href, known?.etag);
        return;
      }
      const current = await getICloudEvent(href);
      const next = applyIcsMutation(current.ics, { uid, options, delete: true });
      if (!next.includes('BEGIN:VEVENT')) {
        await deleteICloudEvent(href, current.etag || known?.etag);
        return;
      }
      await putICloudRaw({ href, ics: next, etag: current.etag || known?.etag });
    },
  };
}
