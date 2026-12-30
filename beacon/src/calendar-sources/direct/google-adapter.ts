import type { CalendarEvent, RecurrenceFrequency } from '../../types';
import type { CalendarSource, CalendarSourceInfo, EventMutationInput, EventMutationOptions } from '../types';
import { requestAllowlisted } from './http';
import { assertGoogleApiUrl } from './hosts';
import { getValidAccessToken } from './oauth';
import { nativeIdFromDirectCalendarId, toDirectCalendarId } from './ids';
import { loadDirectCalendarSettings } from './settings';
import { vaultGetAccountLabel } from './vault';
import { getDirectCache, setDirectCache } from './cache';
import { applySeriesAllTimes, untilBeforeInstance } from './series-edit';

const API = 'https://www.googleapis.com/calendar/v3';

async function gfetch(url: string, init: { method?: string; body?: unknown } = {}) {
  const token = await getValidAccessToken('google');
  const res = await requestAllowlisted(
    {
      url,
      method: init.method || 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      data: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    },
    assertGoogleApiUrl,
  );
  if (res.status === 401) throw new Error('oauth_reconnect_required');
  if (res.status === 412 || res.status === 409) throw new Error('google_etag_conflict');
  if (res.status >= 400) throw new Error('google_request_failed');
  return res.data ? JSON.parse(res.data) : {};
}

function rruleFromGoogle(recurrence?: string[]): { recurrence?: RecurrenceFrequency; rrule?: string } {
  const rule = recurrence?.find((r) => r.startsWith('RRULE:'));
  if (!rule) return {};
  const body = rule.slice(6);
  const freq = /FREQ=([A-Z]+)/.exec(body)?.[1]?.toLowerCase();
  const recurrenceFreq = freq === 'daily' || freq === 'weekly' || freq === 'monthly' ? freq : undefined;
  return { recurrence: recurrenceFreq, rrule: body };
}

function googleStartMs(ev: Record<string, unknown>): number {
  const startObj = (ev.start || {}) as { date?: string; dateTime?: string };
  if (startObj.date) return Date.parse(`${startObj.date}T00:00:00`);
  return Date.parse(startObj.dateTime || '');
}

function mapGoogleEvent(
  ev: Record<string, unknown>,
  cal: CalendarSourceInfo,
  seriesStartMs?: number,
): CalendarEvent {
  const startObj = (ev.start || {}) as { date?: string; dateTime?: string };
  const endObj = (ev.end || {}) as { date?: string; dateTime?: string };
  const allDay = !!startObj.date;
  const start = allDay ? startObj.date! : (startObj.dateTime || '').replace(/Z$/, '').slice(0, 19);
  const end = allDay ? (endObj.date || startObj.date!) : (endObj.dateTime || '').replace(/Z$/, '').slice(0, 19);
  const rec = rruleFromGoogle(ev.recurrence as string[] | undefined);
  const recurring = !!(ev.recurringEventId || rec.rrule);
  const startMs = allDay ? Date.parse(`${start}T00:00:00`) : Date.parse(startObj.dateTime || start);
  return {
    id: `google-ev:${String(ev.id)}`,
    title: String(ev.summary || '(No title)'),
    start,
    end,
    allDay,
    description: typeof ev.description === 'string' ? ev.description : undefined,
    location: typeof ev.location === 'string' ? ev.location : undefined,
    calendarId: cal.id,
    calendarName: cal.name,
    color: cal.color,
    hasStableId: true,
    sourceKind: 'google',
    readOnly: cal.readOnly,
    externalEventId: String(ev.id),
    instanceStartMs: startMs,
    isPartOfSeries: recurring,
    seriesMasterId: typeof ev.recurringEventId === 'string' ? ev.recurringEventId : String(ev.id),
    seriesStartMs: seriesStartMs ?? startMs,
    recurrence: rec.recurrence,
  };
}

function mutationToGoogle(data: EventMutationInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    summary: data.summary || 'Event',
    description: data.description,
    location: data.location,
  };
  if (data.start_date) {
    body.start = { date: data.start_date };
    body.end = { date: data.end_date || data.start_date };
  } else {
    body.start = { dateTime: data.start_date_time, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    body.end = { dateTime: data.end_date_time, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  }
  if (data.rrule) body.recurrence = [`RRULE:${data.rrule}`];
  else if (data.recurrence && data.recurrence !== 'none') {
    let rule = `FREQ=${data.recurrence.toUpperCase()}`;
    if (data.recurrenceEnd) rule += `;UNTIL=${data.recurrenceEnd.replace(/-/g, '')}T235959Z`;
    body.recurrence = [`RRULE:${rule}`];
  }
  return body;
}

export function createGoogleCalendarSource(): CalendarSource {
  return {
    id: 'google',
    kind: 'google',

    async listCalendars(): Promise<CalendarSourceInfo[]> {
      const settings = await loadDirectCalendarSettings();
      if (!settings.google.connected) return [];
      const json = await gfetch(`${API}/users/me/calendarList`);
      const items = Array.isArray(json.items) ? json.items : [];
      const selected = new Set(settings.google.selectedIds);
      const accountLabel = await vaultGetAccountLabel('google');
      const listed: CalendarSourceInfo[] = items.map((item: Record<string, unknown>) => ({
        id: toDirectCalendarId('google', String(item.id)),
        name: String(item.summary || 'Calendar'),
        color: settings.google.colorOverrides[String(item.id)]
          || (typeof item.backgroundColor === 'string' ? item.backgroundColor : '#3b82f6'),
        sourceKind: 'google',
        readOnly: item.accessRole === 'reader' || item.accessRole === 'freeBusyReader',
        accountLabel,
      }));
      const visible = selected.size === 0 ? listed : listed.filter((c) => selected.has(nativeIdFromDirectCalendarId(c.id) || ''));
      const cached = getDirectCache('google');
      setDirectCache('google', { calendars: visible, events: cached?.events || [] });
      return visible;
    },

    async listEvents(range): Promise<CalendarEvent[]> {
      const calendars = await this.listCalendars();
      const events: CalendarEvent[] = [];
      for (const cal of calendars) {
        const id = nativeIdFromDirectCalendarId(cal.id);
        if (!id) continue;
        const params = new URLSearchParams({
          timeMin: range.start.toISOString(),
          timeMax: range.end.toISOString(),
          singleEvents: 'true',
          orderBy: 'startTime',
          maxResults: '2500',
        });
        const json = await gfetch(`${API}/calendars/${encodeURIComponent(id)}/events?${params}`);
        const items = Array.isArray(json.items) ? json.items : [];
        const masterStarts = new Map<string, number>();
        for (const item of items) {
          const masterId = typeof item.recurringEventId === 'string' ? item.recurringEventId : '';
          if (!masterId || masterStarts.has(masterId)) continue;
          try {
            const master = await gfetch(`${API}/calendars/${encodeURIComponent(id)}/events/${encodeURIComponent(masterId)}`);
            masterStarts.set(masterId, googleStartMs(master));
          } catch {
            /* Leave series start unset so a time change cannot offer All with a guessed anchor. */
          }
        }
        for (const item of items) {
          const masterId = typeof item.recurringEventId === 'string' ? item.recurringEventId : undefined;
          const seriesStartMs = masterId ? masterStarts.get(masterId) : undefined;
          events.push(mapGoogleEvent(
            item,
            cal,
            typeof seriesStartMs === 'number' && Number.isFinite(seriesStartMs) ? seriesStartMs : undefined,
          ));
        }
      }
      setDirectCache('google', { calendars, events });
      return events.sort((a, b) => a.start.localeCompare(b.start));
    },

    async createEvent(calendarId, data) {
      const id = nativeIdFromDirectCalendarId(calendarId);
      if (!id) throw new Error('invalid_google_calendar');
      await gfetch(`${API}/calendars/${encodeURIComponent(id)}/events`, {
        method: 'POST',
        body: mutationToGoogle(data),
      });
    },

    async updateEvent(calendarId, eventId, data, options?: EventMutationOptions) {
      const calId = nativeIdFromDirectCalendarId(calendarId);
      if (!calId) throw new Error('invalid_google_calendar');
      const nativeEventId = eventId.replace(/^google-ev:/, '');
      const masterId = options?.seriesMasterId || nativeEventId;
      if (options?.scope === 'all') {
        let seriesStartMs = options.seriesStartMs;
        if (typeof seriesStartMs !== 'number' || !Number.isFinite(seriesStartMs)) {
          const master = await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(masterId)}`);
          seriesStartMs = googleStartMs(master);
        }
        const shifted = applySeriesAllTimes(data, { ...options, seriesStartMs });
        await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(masterId)}`, {
          method: 'PATCH',
          body: mutationToGoogle(shifted),
        });
        return;
      }
      if (options?.scope === 'thisAndFuture') {
        const instanceStartMs = options.instanceStartMs;
        if (typeof instanceStartMs !== 'number') throw new Error('instance_start_required');
        const master = await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(masterId)}`);
        const seriesStartMs = options.seriesStartMs ?? googleStartMs(master);
        if (instanceStartMs <= seriesStartMs + 1000) {
          const shifted = applySeriesAllTimes(data, { ...options, seriesStartMs });
          await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(masterId)}`, {
            method: 'PATCH',
            body: mutationToGoogle(shifted),
          });
          return;
        }
        const recurrence = Array.isArray(master.recurrence) ? [...master.recurrence] as string[] : [];
        const nextRules = recurrence.map((rule) => {
          if (!rule.startsWith('RRULE:')) return rule;
          const cleaned = rule.slice(6).split(';').filter((p) => !/^UNTIL=/i.test(p) && !/^COUNT=/i.test(p)).join(';');
          return `RRULE:${cleaned};UNTIL=${untilBeforeInstance(instanceStartMs)}`;
        });
        await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(masterId)}`, {
          method: 'PATCH',
          body: { recurrence: nextRules },
        });
        await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events`, {
          method: 'POST',
          body: mutationToGoogle(data),
        });
        return;
      }
      await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(nativeEventId)}`, {
        method: 'PATCH',
        body: mutationToGoogle(data),
      });
    },

    async deleteEvent(calendarId, eventId, options?: EventMutationOptions) {
      const calId = nativeIdFromDirectCalendarId(calendarId);
      if (!calId) throw new Error('invalid_google_calendar');
      const nativeEventId = eventId.replace(/^google-ev:/, '');
      const masterId = options?.seriesMasterId || nativeEventId;
      if (options?.scope === 'all') {
        await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(masterId)}`, {
          method: 'DELETE',
        });
        return;
      }
      if (options?.scope === 'thisAndFuture') {
        const instanceStartMs = options.instanceStartMs;
        if (typeof instanceStartMs !== 'number') throw new Error('instance_start_required');
        const master = await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(masterId)}`);
        const seriesStartMs = options.seriesStartMs ?? googleStartMs(master);
        if (instanceStartMs <= seriesStartMs + 1000) {
          await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(masterId)}`, {
            method: 'DELETE',
          });
          return;
        }
        const recurrence = Array.isArray(master.recurrence) ? [...master.recurrence] as string[] : [];
        const nextRules = recurrence.map((rule) => {
          if (!rule.startsWith('RRULE:')) return rule;
          const cleaned = rule.slice(6).split(';').filter((p) => !/^UNTIL=/i.test(p) && !/^COUNT=/i.test(p)).join(';');
          return `RRULE:${cleaned};UNTIL=${untilBeforeInstance(instanceStartMs)}`;
        });
        await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(masterId)}`, {
          method: 'PATCH',
          body: { recurrence: nextRules },
        });
        return;
      }
      await gfetch(`${API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(nativeEventId)}`, {
        method: 'DELETE',
      });
    },
  };
}
