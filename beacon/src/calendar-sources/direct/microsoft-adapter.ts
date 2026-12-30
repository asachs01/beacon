import type { CalendarEvent, RecurrenceFrequency } from '../../types';
import type { CalendarSource, CalendarSourceInfo, EventMutationInput, EventMutationOptions } from '../types';
import { requestAllowlisted } from './http';
import { assertMicrosoftApiUrl } from './hosts';
import { getValidAccessToken } from './oauth';
import { nativeIdFromDirectCalendarId, toDirectCalendarId } from './ids';
import { loadDirectCalendarSettings } from './settings';
import { vaultGetAccountLabel } from './vault';
import { getDirectCache, setDirectCache } from './cache';
import { applySeriesAllTimes, untilDateBeforeInstance } from './series-edit';

const GRAPH = 'https://graph.microsoft.com/v1.0';

async function mfetch(url: string, init: { method?: string; body?: unknown } = {}) {
  const token = await getValidAccessToken('microsoft');
  const res = await requestAllowlisted(
    {
      url,
      method: init.method || 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'outlook.timezone="UTC"',
      },
      data: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    },
    assertMicrosoftApiUrl,
  );
  if (res.status === 401) throw new Error('oauth_reconnect_required');
  if (res.status === 412 || res.status === 409) throw new Error('microsoft_etag_conflict');
  if (res.status >= 400) throw new Error('microsoft_request_failed');
  if (res.status === 204 || !res.data) return {};
  return JSON.parse(res.data);
}

function graphDate(value?: { dateTime?: string; timeZone?: string }, allDay?: boolean): string {
  if (!value?.dateTime) return '';
  if (allDay) return value.dateTime.slice(0, 10);
  const raw = value.dateTime.endsWith('Z') ? value.dateTime : `${value.dateTime}Z`;
  const d = new Date(raw);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function graphStartMs(ev: Record<string, unknown>): number {
  const allDay = ev.isAllDay === true;
  const start = graphDate(ev.start as { dateTime?: string }, allDay);
  return Date.parse(allDay ? `${start}T00:00:00` : start);
}

function mapGraphEvent(ev: Record<string, unknown>, cal: CalendarSourceInfo, seriesStartMs?: number): CalendarEvent {
  const allDay = ev.isAllDay === true;
  const start = graphDate(ev.start as { dateTime?: string }, allDay);
  const end = graphDate(ev.end as { dateTime?: string }, allDay);
  const seriesMasterId = typeof ev.seriesMasterId === 'string' ? ev.seriesMasterId : String(ev.id);
  const recurring = ev.type === 'occurrence' || ev.type === 'exception' || ev.type === 'seriesMaster';
  const pattern = (ev.recurrence as { pattern?: { type?: string } } | undefined)?.pattern?.type?.toLowerCase();
  const recurrence = pattern === 'daily' || pattern === 'weekly' || pattern === 'monthly' || pattern === 'absolutemonthly'
    ? (pattern === 'absolutemonthly' ? 'monthly' : pattern) as RecurrenceFrequency
    : undefined;
  return {
    id: `microsoft-ev:${String(ev.id)}`,
    title: String(ev.subject || '(No title)'),
    start,
    end,
    allDay,
    description: typeof (ev.body as { content?: string } | undefined)?.content === 'string'
      ? String((ev.body as { content?: string }).content).replace(/<[^>]+>/g, '')
      : undefined,
    location: typeof (ev.location as { displayName?: string } | undefined)?.displayName === 'string'
      ? (ev.location as { displayName?: string }).displayName
      : undefined,
    calendarId: cal.id,
    calendarName: cal.name,
    color: cal.color,
    hasStableId: true,
    sourceKind: 'microsoft',
    readOnly: cal.readOnly,
    externalEventId: String(ev.id),
    instanceStartMs: Date.parse(allDay ? `${start}T00:00:00` : start),
    isPartOfSeries: recurring,
    seriesMasterId,
    seriesStartMs: seriesStartMs ?? Date.parse(allDay ? `${start}T00:00:00` : start),
    recurrence,
  };
}

function mutationToGraph(data: EventMutationInput): Record<string, unknown> {
  const allDay = !!data.start_date;
  const tz = 'UTC';
  const body: Record<string, unknown> = {
    subject: data.summary || 'Event',
    body: { contentType: 'text', content: data.description || '' },
    location: { displayName: data.location || '' },
    isAllDay: allDay,
  };
  if (allDay) {
    body.start = { dateTime: `${data.start_date}T00:00:00`, timeZone: tz };
    body.end = { dateTime: `${data.end_date || data.start_date}T00:00:00`, timeZone: tz };
  } else {
    body.start = { dateTime: new Date(data.start_date_time || '').toISOString().slice(0, 19), timeZone: tz };
    body.end = { dateTime: new Date(data.end_date_time || '').toISOString().slice(0, 19), timeZone: tz };
  }
  if (data.recurrence && data.recurrence !== 'none') {
    body.recurrence = {
      pattern: {
        type: data.recurrence === 'monthly' ? 'absoluteMonthly' : data.recurrence,
        interval: 1,
      },
      range: data.recurrenceEnd
        ? { type: 'endDate', startDate: (data.start_date || data.start_date_time || '').slice(0, 10), endDate: data.recurrenceEnd }
        : { type: 'noEnd', startDate: (data.start_date || data.start_date_time || '').slice(0, 10) },
    };
  }
  return body;
}

export function createMicrosoftCalendarSource(): CalendarSource {
  return {
    id: 'microsoft',
    kind: 'microsoft',

    async listCalendars(): Promise<CalendarSourceInfo[]> {
      const settings = await loadDirectCalendarSettings();
      if (!settings.microsoft.connected) return [];
      const json = await mfetch(`${GRAPH}/me/calendars`);
      const items = Array.isArray(json.value) ? json.value : [];
      const selected = new Set(settings.microsoft.selectedIds);
      const accountLabel = await vaultGetAccountLabel('microsoft');
      const listed: CalendarSourceInfo[] = items.map((item: Record<string, unknown>) => ({
        id: toDirectCalendarId('microsoft', String(item.id)),
        name: String(item.name || 'Calendar'),
        color: settings.microsoft.colorOverrides[String(item.id)]
          || (typeof item.hexColor === 'string' && item.hexColor.startsWith('#') ? item.hexColor : '#0078d4'),
        sourceKind: 'microsoft',
        readOnly: item.canEdit === false,
        accountLabel,
      }));
      const visible = selected.size === 0 ? listed : listed.filter((c) => selected.has(nativeIdFromDirectCalendarId(c.id) || ''));
      const cached = getDirectCache('microsoft');
      setDirectCache('microsoft', { calendars: visible, events: cached?.events || [] });
      return visible;
    },

    async listEvents(range): Promise<CalendarEvent[]> {
      const calendars = await this.listCalendars();
      const events: CalendarEvent[] = [];
      for (const cal of calendars) {
        const id = nativeIdFromDirectCalendarId(cal.id);
        if (!id) continue;
        const params = new URLSearchParams({
          startDateTime: range.start.toISOString(),
          endDateTime: range.end.toISOString(),
          $top: '500',
        });
        const json = await mfetch(`${GRAPH}/me/calendars/${encodeURIComponent(id)}/calendarView?${params}`);
        const items = Array.isArray(json.value) ? json.value : [];
        const masterStarts = new Map<string, number>();
        for (const item of items) {
          const masterId = typeof item.seriesMasterId === 'string' ? item.seriesMasterId : '';
          if (!masterId || masterStarts.has(masterId)) continue;
          try {
            const master = await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`);
            masterStarts.set(masterId, graphStartMs(master));
          } catch {
            /* Leave series start unset so a time change cannot offer All with a guessed anchor. */
          }
        }
        for (const item of items) {
          const masterId = typeof item.seriesMasterId === 'string' ? item.seriesMasterId : undefined;
          const seriesStartMs = masterId ? masterStarts.get(masterId) : undefined;
          events.push(mapGraphEvent(
            item,
            cal,
            typeof seriesStartMs === 'number' && Number.isFinite(seriesStartMs) ? seriesStartMs : undefined,
          ));
        }
      }
      setDirectCache('microsoft', { calendars, events });
      return events.sort((a, b) => a.start.localeCompare(b.start));
    },

    async createEvent(calendarId, data) {
      const id = nativeIdFromDirectCalendarId(calendarId);
      if (!id) throw new Error('invalid_microsoft_calendar');
      await mfetch(`${GRAPH}/me/calendars/${encodeURIComponent(id)}/events`, {
        method: 'POST',
        body: mutationToGraph(data),
      });
    },

    async updateEvent(_calendarId, eventId, data, options?: EventMutationOptions) {
      const nativeEventId = eventId.replace(/^microsoft-ev:/, '');
      const masterId = options?.seriesMasterId || nativeEventId;
      if (options?.scope === 'all') {
        let seriesStartMs = options.seriesStartMs;
        if (typeof seriesStartMs !== 'number' || !Number.isFinite(seriesStartMs)) {
          const master = await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`);
          seriesStartMs = graphStartMs(master);
        }
        const shifted = applySeriesAllTimes(data, { ...options, seriesStartMs });
        await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`, {
          method: 'PATCH',
          body: mutationToGraph(shifted),
        });
        return;
      }
      if (options?.scope === 'thisAndFuture') {
        const instanceStartMs = options.instanceStartMs;
        if (typeof instanceStartMs !== 'number') throw new Error('instance_start_required');
        const master = await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`);
        const seriesStartMs = options.seriesStartMs ?? graphStartMs(master);
        if (instanceStartMs <= seriesStartMs + 1000) {
          const shifted = applySeriesAllTimes(data, { ...options, seriesStartMs });
          await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`, {
            method: 'PATCH',
            body: mutationToGraph(shifted),
          });
          return;
        }
        const recurrence = (master.recurrence || {}) as { pattern?: unknown; range?: { startDate?: string } };
        await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`, {
          method: 'PATCH',
          body: {
            recurrence: {
              pattern: recurrence.pattern,
              range: {
                type: 'endDate',
                startDate: recurrence.range?.startDate || untilDateBeforeInstance(seriesStartMs + 86400000),
                endDate: untilDateBeforeInstance(instanceStartMs),
              },
            },
          },
        });
        const calId = nativeIdFromDirectCalendarId(_calendarId);
        if (!calId) throw new Error('invalid_microsoft_calendar');
        await mfetch(`${GRAPH}/me/calendars/${encodeURIComponent(calId)}/events`, {
          method: 'POST',
          body: mutationToGraph(data),
        });
        return;
      }
      await mfetch(`${GRAPH}/me/events/${encodeURIComponent(nativeEventId)}`, {
        method: 'PATCH',
        body: mutationToGraph(data),
      });
    },

    async deleteEvent(_calendarId, eventId, options?: EventMutationOptions) {
      const nativeEventId = eventId.replace(/^microsoft-ev:/, '');
      const masterId = options?.seriesMasterId || nativeEventId;
      if (options?.scope === 'all') {
        await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`, { method: 'DELETE' });
        return;
      }
      if (options?.scope === 'thisAndFuture') {
        const instanceStartMs = options.instanceStartMs;
        if (typeof instanceStartMs !== 'number') throw new Error('instance_start_required');
        const master = await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`);
        const seriesStartMs = options.seriesStartMs ?? graphStartMs(master);
        if (instanceStartMs <= seriesStartMs + 1000) {
          await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`, { method: 'DELETE' });
          return;
        }
        const recurrence = (master.recurrence || {}) as { pattern?: unknown; range?: { startDate?: string } };
        await mfetch(`${GRAPH}/me/events/${encodeURIComponent(masterId)}`, {
          method: 'PATCH',
          body: {
            recurrence: {
              pattern: recurrence.pattern,
              range: {
                type: 'endDate',
                startDate: recurrence.range?.startDate || untilDateBeforeInstance(seriesStartMs + 86400000),
                endDate: untilDateBeforeInstance(instanceStartMs),
              },
            },
          },
        });
        return;
      }
      await mfetch(`${GRAPH}/me/events/${encodeURIComponent(nativeEventId)}`, { method: 'DELETE' });
    },
  };
}
