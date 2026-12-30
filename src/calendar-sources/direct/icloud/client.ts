/**
 * iCloud CalDAV over native HTTPS. Credentials go only to Apple CalDAV hosts.
 */

import { requestAllowlisted, type NativeHttpResponse } from '../http';
import { assertAppleCalDavUrl } from '../hosts';
import { vaultGet } from '../vault';
import {
  calendarDataFromResponse,
  calendarIsReadOnly,
  calendarQueryBody,
  etagFromResponse,
  firstHrefIn,
  firstTagText,
  isCalendarCollection,
  propfindCalendarsBody,
  propfindHomeBody,
  propfindPrincipalBody,
  splitDavResponses,
} from './xml';
import { parseVEvents, serializeVEvent, type ParsedIcsEvent } from './ics';
import type { EventMutationInput } from '../../types';

const BOOTSTRAP = 'https://caldav.icloud.com';

export class ICloudAuthError extends Error {
  constructor() {
    super('icloud_reconnect_required');
    this.name = 'ICloudAuthError';
  }
}

export class ICloudConflictError extends Error {
  constructor() {
    super('icloud_etag_conflict');
    this.name = 'ICloudConflictError';
  }
}

function basicAuth(email: string, password: string): string {
  return `Basic ${btoa(`${email}:${password}`)}`;
}

async function credentials(): Promise<{ email: string; password: string }> {
  const email = await vaultGet('icloud.email');
  const password = await vaultGet('icloud.password');
  if (!email || !password) throw new ICloudAuthError();
  return { email, password };
}

async function dav(
  url: string,
  method: string,
  body?: string,
  extraHeaders?: Record<string, string>,
): Promise<NativeHttpResponse> {
  assertAppleCalDavUrl(url);
  const { email, password } = await credentials();
  const res = await requestAllowlisted(
    {
      url,
      method,
      headers: {
        Authorization: basicAuth(email, password),
        Depth: extraHeaders?.Depth || '0',
        ...(body ? { 'Content-Type': extraHeaders?.['Content-Type'] || 'application/xml; charset=utf-8' } : {}),
        ...extraHeaders,
      },
      data: body,
    },
    assertAppleCalDavUrl,
  );
  if (res.status === 401 || res.status === 403) throw new ICloudAuthError();
  if (res.status === 412) throw new ICloudConflictError();
  return res;
}

function resolveUrl(base: string, href: string): string {
  return new URL(href, base).toString();
}

export async function discoverICloudHome(): Promise<string> {
  const principalRes = await dav(`${BOOTSTRAP}/`, 'PROPFIND', propfindPrincipalBody(), { Depth: '0' });
  if (principalRes.status >= 400) throw new Error('icloud_discovery_failed');
  const principal = firstHrefIn(principalRes.data, 'current-user-principal');
  if (!principal) throw new Error('icloud_principal_missing');
  const principalUrl = resolveUrl(BOOTSTRAP, principal);
  assertAppleCalDavUrl(principalUrl);

  const homeRes = await dav(principalUrl, 'PROPFIND', propfindHomeBody(), { Depth: '0' });
  const home = firstHrefIn(homeRes.data, 'calendar-home-set');
  if (!home) throw new Error('icloud_home_missing');
  const homeUrl = resolveUrl(principalUrl, home);
  assertAppleCalDavUrl(homeUrl);
  return homeUrl;
}

export interface ICloudCalendarInfo {
  href: string;
  name: string;
  color: string;
  readOnly: boolean;
}

export async function listICloudCalendars(homeUrl?: string): Promise<ICloudCalendarInfo[]> {
  const home = homeUrl || (await discoverICloudHome());
  const res = await dav(home, 'PROPFIND', propfindCalendarsBody(), { Depth: '1' });
  const calendars: ICloudCalendarInfo[] = [];
  for (const row of splitDavResponses(res.data)) {
    if (!isCalendarCollection(row.xml)) continue;
    const href = resolveUrl(home, row.href);
    try {
      assertAppleCalDavUrl(href);
    } catch {
      continue;
    }
    const name = firstTagText(row.xml, 'displayname') || 'Calendar';
    const colorRaw = firstTagText(row.xml, 'calendar-color') || '#3b82f6';
    const color = /^#[0-9a-fA-F]{6}/.test(colorRaw) ? colorRaw.slice(0, 7) : '#3b82f6';
    calendars.push({
      href,
      name,
      color,
      readOnly: calendarIsReadOnly(row.xml),
    });
  }
  return calendars;
}

export interface ICloudListedEvent extends ParsedIcsEvent {
  href: string;
  etag?: string;
  calendarHref: string;
}

export async function listICloudEvents(
  calendarHref: string,
  range: { start: Date; end: Date },
): Promise<ICloudListedEvent[]> {
  const res = await dav(calendarHref, 'REPORT', calendarQueryBody(range.start, range.end), {
    Depth: '1',
    'Content-Type': 'application/xml; charset=utf-8',
  });
  const out: ICloudListedEvent[] = [];
  for (const row of splitDavResponses(res.data)) {
    const ics = calendarDataFromResponse(row.xml);
    if (!ics) continue;
    const href = resolveUrl(calendarHref, row.href);
    try {
      assertAppleCalDavUrl(href);
    } catch {
      continue;
    }
    for (const parsed of parseVEvents(ics)) {
      out.push({
        ...parsed,
        href,
        etag: etagFromResponse(row.xml),
        calendarHref,
      });
    }
  }
  return out;
}

export async function putICloudEvent(opts: {
  calendarHref: string;
  uid: string;
  data: EventMutationInput;
  etag?: string;
  create: boolean;
}): Promise<void> {
  const href = opts.calendarHref.replace(/\/?$/, '/') + `${encodeURIComponent(opts.uid)}.ics`;
  assertAppleCalDavUrl(href);
  const headers: Record<string, string> = {
    'Content-Type': 'text/calendar; charset=utf-8',
    Depth: '0',
  };
  if (opts.create) headers['If-None-Match'] = '*';
  else if (opts.etag) headers['If-Match'] = opts.etag.includes('"') ? opts.etag : `"${opts.etag}"`;
  const res = await dav(href, 'PUT', serializeVEvent({ uid: opts.uid, data: opts.data }), headers);
  if (res.status === 412) throw new ICloudConflictError();
  if (res.status >= 400) throw new Error('icloud_write_failed');
}

export async function getICloudEvent(href: string): Promise<{ ics: string; etag?: string }> {
  const res = await dav(href, 'GET', undefined, { Depth: '0' });
  if (res.status >= 400) throw new Error('icloud_read_failed');
  const etag = res.headers.etag || res.headers.ETag;
  return { ics: res.data, etag: etag ? etag.replace(/^"|"$/g, '') : undefined };
}

export async function putICloudRaw(opts: {
  href: string;
  ics: string;
  etag?: string;
  create?: boolean;
}): Promise<void> {
  assertAppleCalDavUrl(opts.href);
  const headers: Record<string, string> = {
    'Content-Type': 'text/calendar; charset=utf-8',
    Depth: '0',
  };
  if (opts.create) headers['If-None-Match'] = '*';
  else if (opts.etag) headers['If-Match'] = opts.etag.includes('"') ? opts.etag : `"${opts.etag}"`;
  const res = await dav(opts.href, 'PUT', opts.ics, headers);
  if (res.status === 412) throw new ICloudConflictError();
  if (res.status >= 400) throw new Error('icloud_write_failed');
}

export async function deleteICloudEvent(href: string, etag?: string): Promise<void> {
  const headers: Record<string, string> = { Depth: '0' };
  if (etag) headers['If-Match'] = etag.includes('"') ? etag : `"${etag}"`;
  const res = await dav(href, 'DELETE', undefined, headers);
  if (res.status === 412) throw new ICloudConflictError();
  if (res.status >= 400 && res.status !== 404) throw new Error('icloud_delete_failed');
}

export async function verifyICloudLogin(email: string, password: string): Promise<void> {
  // Caller stores credentials first so dav() can read them. If discovery fails, wipe.
  void email;
  void password;
  await discoverICloudHome();
}
