import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAddonBaseUrl } from './addon-connection';
import {
  getDeviceSessionToken,
  installDeviceSessionFetch,
  PAIRING_REQUIRED_EVENT,
  resetDeviceSessionFetchForTests,
  setDeviceSessionToken,
  withDeviceSession,
} from './device-session';

const ADDON = 'http://homeassistant.local:3000';

describe('native device session on Beacon URLs', () => {
  afterEach(() => {
    setDeviceSessionToken(null);
    setAddonBaseUrl(null);
    resetDeviceSessionFetchForTests();
    vi.unstubAllGlobals();
  });

  it('adds the session query only for relative Beacon URLs and the same-origin sensor bridge', () => {
    setDeviceSessionToken('native-token');
    expect(withDeviceSession('/api/media_source/local/a.jpg')).toBe('/api/media_source/local/a.jpg?session=native-token');
    expect(withDeviceSession('/beacon-api/google-photos/file/abc/one.jpg?v=1'))
      .toBe('/beacon-api/google-photos/file/abc/one.jpg?v=1&session=native-token');
    expect(withDeviceSession('https://ha.local/api/websocket')).toBe('https://ha.local/api/websocket');
    const bridge = `${window.location.origin.replace(/^http/, 'ws')}/beacon-ws/ha`;
    expect(withDeviceSession(bridge)).toBe(`${bridge}?session=native-token`);
    const intercom = `${window.location.origin.replace(/^http/, 'ws')}/beacon-ws/intercom`;
    expect(withDeviceSession(intercom)).toBe(`${intercom}?session=native-token`);
    // A beacon-ws path on some other host is not Beacon. The token stays off it.
    expect(withDeviceSession('wss://tablet.local/beacon-ws/ha')).toBe('wss://tablet.local/beacon-ws/ha');
    expect(withDeviceSession('wss://tablet.local/beacon-ws/intercom')).toBe('wss://tablet.local/beacon-ws/intercom');
    setDeviceSessionToken(null);
    expect(withDeviceSession('/api/states')).toBe('/api/states');
  });

  it('scopes the session token to the add-on origin and never another host', () => {
    setAddonBaseUrl(ADDON);
    setDeviceSessionToken('native-token');
    expect(withDeviceSession('/api/media_source/local/a.jpg'))
      .toBe(`${ADDON}/api/media_source/local/a.jpg?session=native-token`);
    expect(withDeviceSession(`${ADDON}/beacon-ws/ha`))
      .toBe(`${ADDON}/beacon-ws/ha?session=native-token`);
    expect(withDeviceSession(`${ADDON}/beacon-ws/intercom`))
      .toBe(`${ADDON}/beacon-ws/intercom?session=native-token`);

    const pageSocket = `${window.location.origin.replace(/^http/, 'ws')}/api/websocket`;
    expect(withDeviceSession(pageSocket)).toBe(`${ADDON.replace(/^http/, 'ws')}/api/websocket?session=native-token`);

    const others = [
      'https://ha.local/api/websocket',
      'http://homeassistant.local:3000.evil.com/api/states',
      'http://homeassistant.local:3001/api/states',
      'https://homeassistant.local:3000/api/states',
      'http://evil.example/api/states?next=http://homeassistant.local:3000',
      'http://not-homeassistant.local:3000/api/states',
      'wss://homeassistant.local:3000.evil.com/beacon-ws/ha',
    ];
    for (const url of others) {
      expect(withDeviceSession(url), url).toBe(url);
    }
  });

  it('sends the bearer token only to the add-on origin', async () => {
    setAddonBaseUrl(ADDON);
    setDeviceSessionToken('native-token');
    const seen: Array<{ url: string; authorization: string | null }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url: typeof input === 'string' ? input : input.toString(),
        authorization: headers.get('Authorization'),
      });
      return new Response('{}', { status: 200 });
    }));
    installDeviceSessionFetch();

    await fetch('/api/states');
    await fetch(`${ADDON}/beacon-api/runtime-config`);
    await fetch('http://homeassistant.local:3000.evil.com/api/states');
    await fetch('http://evil.example/api/states?next=http://homeassistant.local:3000');
    await fetch('https://ha.local/api/websocket');

    expect(seen.map((call) => call.url)).toEqual([
      `${ADDON}/api/states`,
      `${ADDON}/beacon-api/runtime-config`,
      'http://homeassistant.local:3000.evil.com/api/states',
      'http://evil.example/api/states?next=http://homeassistant.local:3000',
      'https://ha.local/api/websocket',
    ]);
    expect(seen[0].authorization).toBe('Bearer native-token');
    expect(seen[1].authorization).toBe('Bearer native-token');
    expect(seen[2].authorization).toBeNull();
    expect(seen[3].authorization).toBeNull();
    expect(seen[4].authorization).toBeNull();
  });

  it('opens websockets on the add-on and leaves every other host untouched', () => {
    setAddonBaseUrl(ADDON);
    setDeviceSessionToken('native-token');
    const opened: string[] = [];
    class FakeSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      constructor(url: string) {
        opened.push(url);
      }
    }
    vi.stubGlobal('WebSocket', FakeSocket);
    installDeviceSessionFetch();
    const pageSocket = `${window.location.origin.replace(/^http/, 'ws')}/beacon-ws/ha`;
    new WebSocket(pageSocket);
    new WebSocket('wss://evil.example/api/websocket');
    new WebSocket('wss://homeassistant.local:3000.evil.com/beacon-ws/ha');
    expect(opened[0]).toBe(`${ADDON.replace(/^http/, 'ws')}/beacon-ws/ha?session=native-token`);
    expect(opened[1]).toBe('wss://evil.example/api/websocket');
    expect(opened[2]).toBe('wss://homeassistant.local:3000.evil.com/beacon-ws/ha');
    expect(opened[1]).not.toContain('native-token');
    expect(opened[2]).not.toContain('session=');
  });

  it('sends a revoked add-on session back to pairing and ignores another host', async () => {
    setAddonBaseUrl(ADDON);
    setDeviceSessionToken('native-token');
    const events: Event[] = [];
    const onRequired = (event: Event) => {
      events.push(event);
    };
    window.addEventListener(PAIRING_REQUIRED_EVENT, onRequired);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ error: 'pairing_required' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    )));
    installDeviceSessionFetch();

    await fetch('http://evil.example/api/states');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toHaveLength(0);
    expect(getDeviceSessionToken()).toBe('native-token');

    await fetch('/api/states');
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(getDeviceSessionToken()).toBeNull();
    window.removeEventListener(PAIRING_REQUIRED_EVENT, onRequired);
  });
});
