import { Capacitor } from '@capacitor/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertAppleCalDavUrl, isAppleCalDavHost } from './hosts';
import { requestAllowlisted, setHttpTransportForTests, type NativeHttpResponse } from './http';
import { expandParsedEvents, parseVEvents, serializeVEvent, wallTimeInZoneToUtcMs } from './icloud/ics';
import { applyIcsMutation } from './icloud/mutate';
import { applySeriesAllTimes } from './series-edit';
import { firstHrefIn, splitDavResponses, calendarQueryBody } from './icloud/xml';
import { googleReversedClientScheme, isGoogleSignInConfigured, isMicrosoftSignInConfigured } from './config';
import { pkceChallengeS256, parseOAuthRedirect, buildAuthorizeUrl, oauthRedirectMatches } from './pkce';
import { redactSecrets } from './redact';
import { looksLikeDeviceDuplicate, duplicateWarningNeeded } from './duplicates';
import {
  vaultClearProvider,
  vaultGet,
  vaultGetAccountLabel,
  vaultSet,
  vaultSetAccountLabel,
  resetMemorySecretsForTests,
  setSecretStoreForTests,
} from './vault';
import { listICloudCalendars, putICloudEvent, ICloudAuthError, ICloudConflictError } from './icloud/client';
import { createGoogleCalendarSource } from './google-adapter';
import { createMicrosoftCalendarSource } from './microsoft-adapter';
import { getValidAccessToken, resumePendingOAuth, setOAuthRuntimeForTests, signInMicrosoft } from './oauth';
import {
  loadDirectCalendarSettings,
  saveDirectCalendarSettings,
  DEFAULT_DIRECT_CALENDAR_SETTINGS,
} from './settings';
import { enterOnDeviceMode, exitOnDeviceMode } from '../../on-device/mode';
import {
  exportOnDeviceJsonState,
  importOnDeviceJsonState,
  ON_DEVICE_BACKUP_EXCLUDED_KEYS,
  ON_DEVICE_JSON_KEYS,
} from '../../on-device/store';
import { clearDirectCache } from './cache';

function res(partial: Partial<NativeHttpResponse> & { status: number }): NativeHttpResponse {
  return { headers: {}, data: '', url: '', ...partial };
}

describe('direct calendar host allowlist', () => {
  it('accepts only Apple CalDAV HTTPS hosts', () => {
    expect(isAppleCalDavHost('caldav.icloud.com')).toBe(true);
    expect(isAppleCalDavHost('p12-caldav.icloud.com')).toBe(true);
    expect(isAppleCalDavHost('evil.example')).toBe(false);
    expect(() => assertAppleCalDavUrl('http://caldav.icloud.com/')).toThrow(/https_required/);
    expect(() => assertAppleCalDavUrl('https://contacts.icloud.com/')).toThrow(/caldav_host_not_allowed/);
  });
});

describe('allowlisted redirects', () => {
  afterEach(() => setHttpTransportForTests(null));

  it('follows a redirect only onto an allowed Apple host and never sends auth elsewhere', async () => {
    const seen: string[] = [];
    setHttpTransportForTests(async (req) => {
      seen.push(req.url);
      if (req.url === 'https://caldav.icloud.com/') {
        return res({ status: 301, headers: { location: 'https://p42-caldav.icloud.com/123/principal/' }, url: req.url });
      }
      return res({ status: 207, data: '<ok/>', url: req.url });
    });
    const out = await requestAllowlisted(
      { url: 'https://caldav.icloud.com/', method: 'PROPFIND', headers: { Authorization: 'Basic abc' } },
      assertAppleCalDavUrl,
    );
    expect(out.status).toBe(207);
    expect(seen).toEqual(['https://caldav.icloud.com/', 'https://p42-caldav.icloud.com/123/principal/']);
  });

  it('repeats PROPFIND on an allowed redirect and does not follow a foreign Location', async () => {
    const methods: string[] = [];
    setHttpTransportForTests(async (req) => {
      methods.push(`${req.method} ${req.url}`);
      expect(req.disableRedirects).toBe(true);
      if (req.url === 'https://caldav.icloud.com/') {
        return res({ status: 301, headers: { location: 'https://p42-caldav.icloud.com/123/principal/' }, url: req.url });
      }
      return res({ status: 207, data: '<ok/>', url: req.url });
    });
    await requestAllowlisted(
      { url: 'https://caldav.icloud.com/', method: 'PROPFIND', headers: { Authorization: 'Basic abc' }, data: '<propfind/>' },
      assertAppleCalDavUrl,
    );
    expect(methods).toEqual([
      'PROPFIND https://caldav.icloud.com/',
      'PROPFIND https://p42-caldav.icloud.com/123/principal/',
    ]);
  });

  it('blocks a redirect to a non-Apple host', async () => {
    const seen: string[] = [];
    setHttpTransportForTests(async (req) => {
      seen.push(req.url);
      return res({
        status: 302,
        headers: { location: 'https://attacker.example/steal' },
        url: req.url,
      });
    });
    await expect(requestAllowlisted(
      { url: 'https://caldav.icloud.com/', method: 'PROPFIND', headers: { Authorization: 'Basic abc' } },
      assertAppleCalDavUrl,
    )).rejects.toThrow(/caldav_host_not_allowed|https_required/);
    expect(seen).toEqual(['https://caldav.icloud.com/']);
  });
});

describe('iCloud ICS', () => {
  it('parses timed events, all-day events, TZID, and RRULE', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:one
SUMMARY:Practice
DTSTART;TZID=America/New_York:20260401T160000
DTEND;TZID=America/New_York:20260401T170000
RRULE:FREQ=WEEKLY;UNTIL=20260501T235959Z
END:VEVENT
BEGIN:VEVENT
UID:two
SUMMARY:Holiday
DTSTART;VALUE=DATE:20260402
DTEND;VALUE=DATE:20260403
END:VEVENT
END:VCALENDAR`;
    const events = parseVEvents(ics);
    expect(events).toHaveLength(2);
    expect(events[0].summary).toBe('Practice');
    expect(events[0].recurrence).toBe('weekly');
    expect(events[1].allDay).toBe(true);
    expect(events[1].start).toBe('2026-04-02');
  });

  it('serializes a VEVENT for PUT', () => {
    const body = serializeVEvent({
      uid: 'abc',
      data: {
        summary: 'New',
        start_date_time: '2026-04-01T10:00:00',
        end_date_time: '2026-04-01T11:00:00',
      },
    });
    expect(body).toContain('UID:abc');
    expect(body).toContain('SUMMARY:New');
    expect(body).toContain('BEGIN:VEVENT');
  });

  it('converts a zoned wall time', () => {
    const ms = wallTimeInZoneToUtcMs(2026, 4, 1, 16, 0, 0, 'UTC');
    expect(ms).toBe(Date.UTC(2026, 3, 1, 16, 0, 0));
  });
});

describe('CalDAV XML', () => {
  it('reads principal href and calendar collections', () => {
    const xml = `<d:multistatus xmlns:d="DAV:">
      <d:response><d:href>/</d:href><d:propstat><d:prop>
        <d:current-user-principal><d:href>/123/principal/</d:href></d:current-user-principal>
      </d:prop></d:propstat></d:response>
    </d:multistatus>`;
    expect(firstHrefIn(xml, 'current-user-principal')).toBe('/123/principal/');
    expect(splitDavResponses(xml)).toHaveLength(1);
    expect(calendarQueryBody(new Date('2026-04-01T00:00:00Z'), new Date('2026-04-02T00:00:00Z'))).toContain('time-range');
  });
});

describe('OAuth config and PKCE', () => {
  it('hides Google and Microsoft when client IDs are unset', () => {
    expect(isGoogleSignInConfigured('ios')).toBe(false);
    expect(isMicrosoftSignInConfigured()).toBe(false);
    expect(googleReversedClientScheme('123-abc.apps.googleusercontent.com')).toBe(
      'com.googleusercontent.apps.123-abc',
    );
  });

  it('builds a PKCE authorize URL and parses the redirect', async () => {
    const challenge = await pkceChallengeS256('verifier-value-for-test-0123456789ab');
    expect(challenge.length).toBeGreaterThan(20);
    const url = buildAuthorizeUrl({
      authorizeEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      clientId: 'cid',
      redirectUri: 'com.googleusercontent.apps.x:/oauth2redirect',
      scopes: ['calendar'],
      state: 'st',
      challenge,
    });
    expect(url).toContain('code_challenge_method=S256');
    expect(parseOAuthRedirect('msauth.com.sachshaus.beacon://auth?code=abc&state=st')).toEqual({
      code: 'abc',
      state: 'st',
      error: undefined,
    });
  });

  it('matches only the registered OAuth redirect URI', () => {
    expect(oauthRedirectMatches(
      'com.googleusercontent.apps.x:/oauth2redirect?code=abc&state=st',
      'com.googleusercontent.apps.x:/oauth2redirect',
    )).toBe(true);
    expect(oauthRedirectMatches(
      'msauth.com.sachshaus.beacon://auth?code=abc&state=st',
      'msauth.com.sachshaus.beacon://auth',
    )).toBe(true);
    expect(oauthRedirectMatches(
      'msauth://com.sachshaus.beacon/Rbr/JD33udLd8qhC7hjOCA0uSl0=?code=abc',
      'msauth://com.sachshaus.beacon/Rbr%2FJD33udLd8qhC7hjOCA0uSl0%3D',
    )).toBe(true);
    expect(oauthRedirectMatches(
      'capacitor://localhost/oauth2redirect?code=abc',
      'com.googleusercontent.apps.x:/oauth2redirect',
    )).toBe(false);
    expect(oauthRedirectMatches(
      'https://example.com/oauth2redirect?code=abc&state=st',
      'msauth.com.sachshaus.beacon://auth',
    )).toBe(false);
    expect(oauthRedirectMatches(
      'msauth.com.sachshaus.beacon://other?code=abc&state=st',
      'msauth.com.sachshaus.beacon://auth',
    )).toBe(false);
  });
});

describe('redaction, vault, duplicates, backup', () => {
  beforeEach(() => {
    localStorage.clear();
    enterOnDeviceMode();
    resetMemorySecretsForTests();
    setSecretStoreForTests(null);
    clearDirectCache();
  });
  afterEach(() => {
    exitOnDeviceMode();
    localStorage.clear();
    setHttpTransportForTests(null);
  });

  it('redacts bearer and basic credentials', () => {
    expect(redactSecrets('Authorization: Bearer tok_abc')).toContain('[redacted]');
    expect(redactSecrets('Basic YWJj')).toContain('[redacted]');
  });

  it('stores and wipes provider secrets in the memory vault', async () => {
    await vaultSet('icloud.email', 'a@icloud.com');
    await vaultSet('icloud.password', 'app-specific');
    expect(await vaultGet('icloud.password')).toBe('app-specific');
    await vaultClearProvider('icloud');
    expect(await vaultGet('icloud.password')).toBeNull();
  });

  it('warns when a remote calendar matches a device calendar', () => {
    expect(looksLikeDeviceDuplicate(
      { name: 'Home', accountLabel: 'a@icloud.com' },
      [{ name: 'Family', accountLabel: 'a@icloud.com' }],
    )).toBe(true);
    expect(duplicateWarningNeeded({
      deviceEnabled: true,
      deviceCalendars: [{ name: 'Home', accountLabel: 'Google' }],
      remoteCalendars: [{ name: 'Home', accountLabel: 'Google' }],
    })).toBe(true);
  });

  it('keeps direct connection state and account labels out of Beacon backups', async () => {
    expect(ON_DEVICE_JSON_KEYS).toContain('beacon-direct-calendar-settings');
    expect(ON_DEVICE_BACKUP_EXCLUDED_KEYS).toContain('beacon-direct-calendar-settings');
    expect(ON_DEVICE_JSON_KEYS.some((k) => /direct-calendar-events|oauth|icloud-password/i.test(k))).toBe(false);
    await vaultSet('icloud.email', 'a@icloud.com');
    await vaultSet('icloud.password', 'app-specific');
    await saveDirectCalendarSettings({
      ...DEFAULT_DIRECT_CALENDAR_SETTINGS,
      icloud: {
        connected: true,
        selectedIds: ['https://p01-caldav.icloud.com/12345/calendars/home/'],
        colorOverrides: { 'https://p01-caldav.icloud.com/12345/calendars/home/': '#ff0000' },
        hideDuplicateWarning: false,
      },
      google: {
        connected: true,
        selectedIds: ['person@gmail.com'],
        colorOverrides: { 'person@gmail.com': '#00ff00' },
        hideDuplicateWarning: false,
      },
    });
    const snap = await exportOnDeviceJsonState();
    const json = JSON.stringify(snap);
    expect(snap['beacon-direct-calendar-settings']).toBeUndefined();
    expect(json).not.toContain('app-specific');
    expect(json).not.toContain('a@icloud.com');
    expect(json).not.toContain('person@gmail.com');
    expect(json).not.toContain('12345');
    expect(await vaultGet('icloud.email')).toBe('a@icloud.com');
  });

  it('never puts the Apple Account email into Beacon JSON backups', async () => {
    const appleEmail = 'family.parent@icloud.com';
    await vaultSet('icloud.email', appleEmail);
    await vaultSet('icloud.password', 'xxxx-xxxx-xxxx-xxxx');
    // Even a mistaken localStorage write of the email must not survive export.
    localStorage.setItem(
      'beacon-direct-calendar-settings',
      JSON.stringify({
        ...DEFAULT_DIRECT_CALENDAR_SETTINGS,
        icloud: {
          connected: true,
          accountLabel: appleEmail,
          selectedIds: [],
          colorOverrides: {},
          hideDuplicateWarning: false,
        },
      }),
    );
    localStorage.setItem('beacon_family_members', JSON.stringify([{ id: 'm1', name: 'Parent' }]));
    const snap = await exportOnDeviceJsonState();
    const json = JSON.stringify(snap);
    expect(snap['beacon-direct-calendar-settings']).toBeUndefined();
    expect(json).not.toContain(appleEmail);
    expect(json).not.toContain('icloud.com');
    expect(json).not.toContain('xxxx-xxxx-xxxx-xxxx');
    expect(await vaultGet('icloud.email')).toBe(appleEmail);
  });

  it('ignores direct settings when restoring an older backup that included them', async () => {
    await importOnDeviceJsonState({
      'beacon-direct-calendar-settings': {
        icloud: {
          connected: true,
          accountLabel: 'leaked@icloud.com',
          selectedIds: ['https://p01-caldav.icloud.com/999/calendars/home/'],
          colorOverrides: {},
          hideDuplicateWarning: false,
        },
      },
    });
    expect(await loadDirectCalendarSettings()).toEqual(DEFAULT_DIRECT_CALENDAR_SETTINGS);
    expect(await vaultGet('icloud.email')).toBeNull();
  });

  it('stores account labels in the vault, not localStorage settings', async () => {
    await vaultSet('icloud.email', 'vault@icloud.com');
    await vaultSetAccountLabel('google', 'Google');
    await saveDirectCalendarSettings({
      ...DEFAULT_DIRECT_CALENDAR_SETTINGS,
      icloud: { connected: true, selectedIds: [], colorOverrides: {}, hideDuplicateWarning: false },
      google: { connected: true, selectedIds: [], colorOverrides: {}, hideDuplicateWarning: false },
    });
    const raw = JSON.parse(localStorage.getItem('beacon-direct-calendar-settings') || '{}');
    expect(JSON.stringify(raw)).not.toContain('vault@icloud.com');
    expect(JSON.stringify(raw)).not.toContain('accountLabel');
    expect(await vaultGetAccountLabel('icloud')).toBe('vault@icloud.com');
    expect(await vaultGetAccountLabel('google')).toBe('Google');
  });
});


describe('mocked iCloud / Google / Microsoft providers', () => {
  beforeEach(async () => {
    localStorage.clear();
    enterOnDeviceMode();
    resetMemorySecretsForTests();
    await vaultSet('icloud.email', 'a@icloud.com');
    await vaultSet('icloud.password', 'app-pw');
    await vaultSet('google.access', 'google-access');
    await vaultSet('google.expiry', String(Date.now() + 60_000));
    await vaultSet('microsoft.access', 'ms-access');
    await vaultSet('microsoft.expiry', String(Date.now() + 60_000));
    await vaultSetAccountLabel('google', 'Google');
    await vaultSetAccountLabel('microsoft', 'Outlook');
    await saveDirectCalendarSettings({
      icloud: { connected: true, selectedIds: [], colorOverrides: {}, hideDuplicateWarning: false },
      google: { connected: true, selectedIds: [], colorOverrides: {}, hideDuplicateWarning: false },
      microsoft: { connected: true, selectedIds: [], colorOverrides: {}, hideDuplicateWarning: false },
    });
  });
  afterEach(() => {
    exitOnDeviceMode();
    setHttpTransportForTests(null);
    localStorage.clear();
  });

  it('lists iCloud calendars from a mocked CalDAV home', async () => {
    setHttpTransportForTests(async (req) => {
      if (req.url === 'https://caldav.icloud.com/' && req.method === 'PROPFIND') {
        return res({
          status: 207,
          url: req.url,
          data: `<d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop>
            <d:current-user-principal><d:href>https://caldav.icloud.com/u/principal/</d:href></d:current-user-principal>
          </d:prop></d:propstat></d:response></d:multistatus>`,
        });
      }
      if (req.url.includes('/principal/')) {
        return res({
          status: 207,
          url: req.url,
          data: `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/u/principal/</d:href><d:propstat><d:prop>
            <c:calendar-home-set><d:href>https://p01-caldav.icloud.com/u/calendars/</d:href></c:calendar-home-set>
          </d:prop></d:propstat></d:response></d:multistatus>`,
        });
      }
      return res({
        status: 207,
        url: req.url,
        data: `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
          <d:response><d:href>https://p01-caldav.icloud.com/u/calendars/home/</d:href>
            <d:propstat><d:prop>
              <d:displayname>Home</d:displayname>
              <d:resourcetype><d:collection/><c:calendar/></d:resourcetype>
              <d:current-user-privilege-set><d:privilege><d:write-content/></d:privilege></d:current-user-privilege-set>
            </d:prop></d:propstat>
          </d:response>
        </d:multistatus>`,
      });
    });
    const cals = await listICloudCalendars();
    expect(cals[0].name).toBe('Home');
    expect(cals[0].href).toContain('p01-caldav.icloud.com');
  });

  it('maps revoked iCloud passwords to reconnect and ETag failures to conflict', async () => {
    setHttpTransportForTests(async (req) => res({ status: 401, url: req.url, data: '' }));
    await expect(listICloudCalendars('https://p01-caldav.icloud.com/u/calendars/')).rejects.toBeInstanceOf(ICloudAuthError);

    setHttpTransportForTests(async (req) => res({ status: 412, url: req.url, data: '' }));
    await expect(putICloudEvent({
      calendarHref: 'https://p01-caldav.icloud.com/u/calendars/home/',
      uid: 'x',
      data: { summary: 'A', start_date_time: '2026-04-01T10:00:00', end_date_time: '2026-04-01T11:00:00' },
      etag: '1',
      create: false,
    })).rejects.toBeInstanceOf(ICloudConflictError);
  });

  it('lists Google calendars and events from a mock', async () => {
    setHttpTransportForTests(async (req) => {
      if (req.url.includes('/calendarList')) {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({ items: [{ id: 'primary', summary: 'Personal', backgroundColor: '#3b82f6', accessRole: 'owner' }] }),
        });
      }
      return res({
        status: 200,
        url: req.url,
        data: JSON.stringify({
          items: [{
            id: 'evt1',
            summary: 'Standup',
            start: { dateTime: '2026-04-01T09:00:00Z' },
            end: { dateTime: '2026-04-01T09:30:00Z' },
          }],
        }),
      });
    });
    const source = createGoogleCalendarSource();
    const cals = await source.listCalendars();
    expect(cals[0].id).toBe('google:primary');
    const events = await source.listEvents({ start: new Date('2026-04-01'), end: new Date('2026-04-02') });
    expect(events[0].title).toBe('Standup');
    expect(events[0].sourceKind).toBe('google');
  });

  it('applies a series-all time delta to the Google master instead of the edited day', async () => {
    const patches: Array<{ url: string; body: string }> = [];
    const seriesStart = Date.parse('2026-04-01T16:00:00');
    const instanceStart = Date.parse('2026-04-08T16:00:00');
    setHttpTransportForTests(async (req) => {
      if (req.method === 'PATCH') {
        patches.push({ url: req.url, body: req.data || '' });
        return res({ status: 200, url: req.url, data: '{}' });
      }
      if (req.url.includes('/events/master1') && !req.url.includes('?')) {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({
            id: 'master1',
            summary: 'Practice',
            start: { dateTime: '2026-04-01T16:00:00' },
            end: { dateTime: '2026-04-01T17:00:00' },
            recurrence: ['RRULE:FREQ=WEEKLY'],
          }),
        });
      }
      if (req.url.includes('/calendarList')) {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({ items: [{ id: 'primary', summary: 'Personal', accessRole: 'owner' }] }),
        });
      }
      return res({
        status: 200,
        url: req.url,
        data: JSON.stringify({
          items: [{
            id: 'master1_20260408T160000Z',
            recurringEventId: 'master1',
            summary: 'Practice',
            start: { dateTime: '2026-04-08T16:00:00' },
            end: { dateTime: '2026-04-08T17:00:00' },
          }],
        }),
      });
    });
    const source = createGoogleCalendarSource();
    const events = await source.listEvents({ start: new Date('2026-04-01'), end: new Date('2026-04-15') });
    expect(events[0].seriesStartMs).toBe(seriesStart);
    await source.updateEvent!(
      'google:primary',
      events[0].id,
      {
        summary: 'Practice',
        start_date_time: '2026-04-08T17:00:00',
        end_date_time: '2026-04-08T18:00:00',
      },
      {
        scope: 'all',
        seriesMasterId: 'master1',
        instanceStartMs: instanceStart,
        seriesStartMs: seriesStart,
      },
    );
    expect(patches).toHaveLength(1);
    expect(patches[0].url).toContain('/events/master1');
    const body = JSON.parse(patches[0].body) as { start: { dateTime: string } };
    expect(body.start.dateTime).toContain('2026-04-01T17:00:00');
    expect(body.start.dateTime).not.toContain('2026-04-08');
  });

  it('creates, edits, and deletes a Google event', async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    setHttpTransportForTests(async (req) => {
      calls.push({ method: req.method, url: req.url, body: req.data });
      return res({ status: req.method === 'DELETE' ? 204 : 200, url: req.url, data: '{}' });
    });
    const source = createGoogleCalendarSource();
    const data = { summary: 'Pickup', start_date_time: '2026-04-01T15:00:00', end_date_time: '2026-04-01T15:30:00' };
    await source.createEvent!('google:primary', data);
    await source.updateEvent!('google:primary', 'google-ev:evt1', data);
    await source.deleteEvent!('google:primary', 'google-ev:evt1');
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PATCH', 'DELETE']);
    expect(calls[0].url).toContain('/calendars/primary/events');
    expect(calls[1].url).toContain('/events/evt1');
    expect(calls[2].url).toContain('/events/evt1');
    const patch = JSON.parse(calls[1].body || '{}') as Record<string, unknown>;
    expect(patch).not.toHaveProperty('attendees');
    expect(patch).not.toHaveProperty('reminders');
    expect(patch.summary).toBe('Pickup');
  });

  it('lists Microsoft calendars from a mock', async () => {
    setHttpTransportForTests(async (req) => {
      if (req.url.includes('/me/calendars') && !req.url.includes('calendarView')) {
        return res({
          status: 200,
          url: req.url,
          data: JSON.stringify({ value: [{ id: 'cal-ms', name: 'Calendar', hexColor: '#0078d4', canEdit: true }] }),
        });
      }
      return res({ status: 200, url: req.url, data: JSON.stringify({ value: [] }) });
    });
    const source = createMicrosoftCalendarSource();
    const cals = await source.listCalendars();
    expect(cals[0].id).toBe('microsoft:cal-ms');
  });

  it('creates, edits, and deletes a Microsoft event', async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    setHttpTransportForTests(async (req) => {
      calls.push({ method: req.method, url: req.url, body: req.data });
      return res({ status: req.method === 'DELETE' ? 204 : 200, url: req.url, data: '{}' });
    });
    const source = createMicrosoftCalendarSource();
    const data = { summary: 'Pickup', start_date_time: '2026-04-01T15:00:00', end_date_time: '2026-04-01T15:30:00' };
    await source.createEvent!('microsoft:cal-ms', data);
    await source.updateEvent!('microsoft:cal-ms', 'microsoft-ev:evt9', data);
    await source.deleteEvent!('microsoft:cal-ms', 'microsoft-ev:evt9');
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PATCH', 'DELETE']);
    expect(calls[0].url).toContain('/me/calendars/cal-ms/events');
    expect(calls[1].url).toContain('/me/events/evt9');
    expect(calls[2].url).toContain('/me/events/evt9');
    const patch = JSON.parse(calls[1].body || '{}') as Record<string, unknown>;
    expect(patch).not.toHaveProperty('attendees');
    expect(patch).not.toHaveProperty('reminderMinutesBeforeStart');
    expect(patch).not.toHaveProperty('isReminderOn');
    expect(patch.subject).toBe('Pickup');
  });

  it('refreshes an expired Google access token', async () => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    vi.stubEnv('VITE_GOOGLE_IOS_CLIENT_ID', 'ios-client.apps.googleusercontent.com');
    await vaultSet('google.access', 'stale');
    await vaultSet('google.expiry', String(Date.now() - 1000));
    await vaultSet('google.refresh', 'refresh-1');
    setHttpTransportForTests(async (req) => {
      expect(req.url).toBe('https://oauth2.googleapis.com/token');
      expect(req.method).toBe('POST');
      expect(req.data).toContain('grant_type=refresh_token');
      expect(req.data).toContain('refresh_token=refresh-1');
      expect(req.data).toContain('client_id=ios-client.apps.googleusercontent.com');
      return res({
        status: 200,
        url: req.url,
        data: JSON.stringify({ access_token: 'fresh', expires_in: 3600 }),
      });
    });
    await expect(getValidAccessToken('google')).resolves.toBe('fresh');
    expect(await vaultGet('google.access')).toBe('fresh');
    expect(await vaultGet('google.refresh')).toBe('refresh-1');
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('rejects an OAuth redirect whose state does not match', async () => {
    vi.stubEnv('VITE_MICROSOFT_CLIENT_ID', 'ms-client');
    setOAuthRuntimeForTests({
      open: async () => undefined,
      wait: async () => 'msauth.com.sachshaus.beacon://auth?code=abc&state=wrong',
    });
    setHttpTransportForTests(async () => {
      throw new Error('token exchange should not run');
    });
    await expect(signInMicrosoft()).rejects.toThrow(/oauth_state_mismatch/);
    expect(await vaultGet('oauth.pending')).toBeNull();
    expect(await vaultGet('microsoft.access')).toBe('ms-access');
    setOAuthRuntimeForTests(null);
    vi.unstubAllEnvs();
  });

  it('finishes a cold-start Microsoft redirect from the stored PKCE verifier', async () => {
    vi.stubEnv('VITE_MICROSOFT_CLIENT_ID', 'ms-client');
    await vaultSet('oauth.pending', JSON.stringify({
      provider: 'microsoft',
      verifier: 'verifier-cold-start',
      state: 'state-cold',
      redirectUri: 'msauth.com.sachshaus.beacon://auth',
      createdAt: Date.now(),
    }));
    setHttpTransportForTests(async (req) => {
      expect(req.url).toBe('https://login.microsoftonline.com/common/oauth2/v2.0/token');
      expect(req.data).toContain('code=cold-code');
      expect(req.data).toContain('code_verifier=verifier-cold-start');
      expect(req.data).toContain('client_id=ms-client');
      return res({
        status: 200,
        url: req.url,
        data: JSON.stringify({ access_token: 'ms-cold', refresh_token: 'ms-refresh', expires_in: 3600 }),
      });
    });
    await expect(resumePendingOAuth('msauth.com.sachshaus.beacon://auth?code=cold-code&state=state-cold')).resolves.toBe(true);
    expect(await vaultGet('microsoft.access')).toBe('ms-cold');
    expect(await vaultGet('microsoft.refresh')).toBe('ms-refresh');
    expect(await vaultGet('oauth.pending')).toBeNull();
    vi.unstubAllEnvs();
  });

  it('ignores a deep link that is not the pending OAuth redirect', async () => {
    vi.stubEnv('VITE_MICROSOFT_CLIENT_ID', 'ms-client');
    await vaultSet('oauth.pending', JSON.stringify({
      provider: 'microsoft',
      verifier: 'verifier-keep',
      state: 'state-keep',
      redirectUri: 'msauth.com.sachshaus.beacon://auth',
      createdAt: Date.now(),
    }));
    setHttpTransportForTests(async () => {
      throw new Error('token exchange should not run');
    });
    await expect(resumePendingOAuth('https://example.com/callback?code=stolen&state=state-keep')).resolves.toBe(false);
    await expect(resumePendingOAuth('capacitor://localhost?code=stolen&state=state-keep')).resolves.toBe(false);
    await expect(resumePendingOAuth('msauth.com.sachshaus.beacon://other?code=stolen&state=state-keep')).resolves.toBe(false);
    const pending = await vaultGet('oauth.pending');
    expect(pending).toContain('verifier-keep');
    expect(await vaultGet('microsoft.access')).toBe('ms-access');
    vi.unstubAllEnvs();
  });
});

describe('series expansion and iCloud scoped edits', () => {
  it('expands a weekly RRULE into instances and keeps the series start', () => {
    const master = parseVEvents(`BEGIN:VCALENDAR
BEGIN:VEVENT
UID:series
SUMMARY:Practice
DTSTART:20260401T160000
DTEND:20260401T170000
RRULE:FREQ=WEEKLY;COUNT=3
END:VEVENT
END:VCALENDAR`)[0];
    const expanded = expandParsedEvents([master], {
      start: new Date('2026-04-01T00:00:00'),
      end: new Date('2026-04-20T00:00:00'),
    });
    expect(expanded).toHaveLength(3);
    expect(expanded[0].start).toBe('2026-04-01T16:00:00');
    expect(expanded[1].start).toBe('2026-04-08T16:00:00');
    expect(expanded[2].seriesStartMs).toBe(Date.parse('2026-04-01T16:00:00'));
  });

  it('shifts the iCloud master by the occurrence delta for scope all', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:series
SUMMARY:Practice
DTSTART:20260401T160000Z
DTEND:20260401T170000Z
RRULE:FREQ=WEEKLY
END:VEVENT
END:VCALENDAR`;
    const next = applyIcsMutation(ics, {
      uid: 'series',
      data: {
        summary: 'Practice',
        start_date_time: '2026-04-08T17:00:00',
        end_date_time: '2026-04-08T18:00:00',
      },
      options: {
        scope: 'all',
        instanceStartMs: Date.parse('2026-04-08T16:00:00'),
        seriesStartMs: Date.parse('2026-04-01T16:00:00'),
      },
    });
    expect(next).toContain('RRULE:FREQ=WEEKLY');
    expect(next).toMatch(/DTSTART:20260401T/);
    expect(next).not.toMatch(/DTSTART:20260408T/);
  });

  it('keeps iCloud attendees and alarms when editing title and times', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:one
SUMMARY:Practice
DTSTART:20260401T160000Z
DTEND:20260401T170000Z
ATTENDEE:mailto:guest@example.com
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER:-PT15M
END:VALARM
END:VEVENT
END:VCALENDAR`;
    const next = applyIcsMutation(ics, {
      uid: 'one',
      data: {
        summary: 'Pickup',
        start_date_time: '2026-04-01T17:00:00',
        end_date_time: '2026-04-01T18:00:00',
      },
    });
    expect(next).toContain('SUMMARY:Pickup');
    expect(next).toContain('ATTENDEE:mailto:guest@example.com');
    expect(next).toContain('BEGIN:VALARM');
    expect(next).toContain('TRIGGER:-PT15M');
  });

  it('deletes one iCloud occurrence with EXDATE and keeps the master RRULE', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:series
SUMMARY:Practice
DTSTART:20260401T160000Z
DTEND:20260401T170000Z
RRULE:FREQ=WEEKLY
END:VEVENT
END:VCALENDAR`;
    const next = applyIcsMutation(ics, {
      uid: 'series',
      delete: true,
      options: {
        scope: 'this',
        instanceStartMs: Date.parse('2026-04-08T16:00:00Z'),
      },
    });
    expect(next).toContain('RRULE:FREQ=WEEKLY');
    expect(next).toContain('EXDATE:');
    expect(next).toContain('BEGIN:VEVENT');
  });

  it('computes master times for a remote series-all edit', () => {
    const shifted = applySeriesAllTimes(
      {
        summary: 'Practice',
        start_date_time: '2026-04-08T17:00:00',
        end_date_time: '2026-04-08T18:30:00',
      },
      {
        scope: 'all',
        instanceStartMs: Date.parse('2026-04-08T16:00:00'),
        seriesStartMs: Date.parse('2026-04-01T16:00:00'),
      },
    );
    expect(shifted.start_date_time).toBe('2026-04-01T17:00:00');
    expect(shifted.end_date_time).toBe('2026-04-01T18:30:00');
  });
});
