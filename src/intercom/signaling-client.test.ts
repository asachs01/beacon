import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAddonBaseUrl } from '../api/addon-connection';
import { setDeviceSessionToken } from '../api/device-session';
import {
  createIntercomReconnect,
  createSignalingClient,
  intercomCloseShouldReconnect,
  intercomReconnectDelay,
  INTERCOM_RECONNECT_MAX_MS,
  intercomWebSocketUrl,
  newCallId,
} from './signaling-client';
import { CALL_ID_RE, MAX_SDP_CHARS } from './messages';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);

interface FakeEvent {
  data?: unknown;
  code?: number;
  reason?: string;
}

class FakeSocket {
  static latest: FakeSocket | null = null;
  url: string;
  readyState = 0;
  sent: string[] = [];
  private listeners = new Map<string, Array<(event: FakeEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeSocket.latest = this;
  }

  addEventListener(type: string, listener: (event: FakeEvent) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emit(type: string, event: FakeEvent = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code = 1000, reason = '') {
    this.readyState = 3;
    this.emit('close', { code, reason });
  }

  open() {
    this.readyState = 1;
    this.emit('open', {});
  }
}

describe('intercom signaling client', () => {
  afterEach(() => {
    setDeviceSessionToken(null);
    setAddonBaseUrl(null);
    FakeSocket.latest = null;
  });

  it('builds a device-session websocket URL and does not call getUserMedia', async () => {
    const getUserMedia = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    setAddonBaseUrl('https://tablet.local');
    setDeviceSessionToken('native-token');
    expect(intercomWebSocketUrl('https://tablet.local/')).toBe(
      'wss://tablet.local/beacon-ws/intercom?session=native-token',
    );
    expect(intercomWebSocketUrl(window.location.origin)).toBe(
      'wss://tablet.local/beacon-ws/intercom?session=native-token',
    );
    expect(intercomWebSocketUrl('https://evil.example')).toBe('wss://evil.example/beacon-ws/intercom');
    expect(CALL_ID_RE.test(newCallId())).toBe(true);

    const seen: string[] = [];
    const client = createSignalingClient({
      url: 'wss://tablet.local/beacon-ws/intercom',
      WebSocketImpl: FakeSocket,
      onMessage: (message) => seen.push(message.type),
    });
    const connecting = client.connect();
    const socket = FakeSocket.latest;
    if (!socket) throw new Error('socket was not created');
    expect(socket.url).toContain('/beacon-ws/intercom?session=native-token');
    socket.open();
    await connecting;
    socket.emit('message', {
      data: JSON.stringify({
        type: 'hello',
        deviceId: A,
        label: 'Kitchen',
        stunUrls: ['turn:evil.example:3478', 'stun:stun.example:19302'],
        screen: { allowPopIn: true, cameraEnabled: false, kid: true, extra: true },
      }),
    });
    socket.emit('message', {
      data: JSON.stringify({
        type: 'invite',
        callId: 'call-client',
        fromDeviceId: B,
        fromLabel: 'Den',
        dropIn: true,
      }),
    });
    expect(client.deviceId).toBe(A);
    expect(client.stunUrls).toEqual(['stun:stun.example:19302']);
    expect(client.screen).toEqual({ allowPopIn: true, cameraEnabled: false, kid: true, showCallButton: true });
    expect(seen).toEqual(['hello', 'invite']);
    expect(getUserMedia).not.toHaveBeenCalled();

    expect(client.invite('call-client', B, true)).toBe(true);
    expect(JSON.parse(socket.sent[0])).toEqual({
      type: 'invite',
      callId: 'call-client',
      targetDeviceId: B,
      dropIn: true,
    });
    expect(client.offer('call-client', 'x'.repeat(MAX_SDP_CHARS + 1))).toBe(false);
    expect(socket.sent).toHaveLength(1);
    expect(client.ice('call-client', { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 })).toBe(true);
    const ice = JSON.parse(socket.sent[1]) as { candidate: Record<string, unknown> };
    expect(ice.candidate).toEqual({ candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 });
    expect(ice.candidate).not.toHaveProperty('usernameFragment');
    expect(getUserMedia).not.toHaveBeenCalled();

    client.close();
    expect(client.invite('call-client', B)).toBe(false);
  });

  it('prefixes the Home Assistant ingress path on the intercom socket', () => {
    window.__BEACON_CONFIG__ = { family_name: 'Ingress' };
    window.history.pushState({}, '', '/api/hassio_ingress/token/');
    expect(intercomWebSocketUrl('https://ha.local')).toBe(
      'wss://ha.local/api/hassio_ingress/token/beacon-ws/intercom',
    );
    delete window.__BEACON_CONFIG__;
    window.history.pushState({}, '', '/');
    expect(intercomWebSocketUrl('https://ha.local')).toBe('wss://ha.local/beacon-ws/intercom');
  });

  it('caps reconnect backoff and treats auth failure as terminal', () => {
    expect(intercomReconnectDelay(0)).toBe(1000);
    expect(intercomReconnectDelay(1)).toBe(2000);
    expect(intercomReconnectDelay(2)).toBe(4000);
    expect(intercomReconnectDelay(20)).toBe(INTERCOM_RECONNECT_MAX_MS);
    expect(intercomCloseShouldReconnect({ code: 1006, reason: '' })).toBe(true);
    expect(intercomCloseShouldReconnect({ code: 1000, reason: '' })).toBe(true);
    expect(intercomCloseShouldReconnect({ code: 4001, reason: 'not_a_device' })).toBe(false);
    expect(intercomCloseShouldReconnect({ code: 4003, reason: 'revoked' })).toBe(false);
    expect(intercomCloseShouldReconnect({ code: 4002, reason: 'replaced' })).toBe(false);
    expect(intercomCloseShouldReconnect({ code: 1006, reason: 'revoked' })).toBe(false);
  });

  it('reconnects after the socket closes and does not hang on a terminal close', async () => {
    vi.useFakeTimers();
    try {
      let opens = 0;
      let failNext = false;
      const reconnect = createIntercomReconnect({
        open: async () => {
          opens += 1;
          if (failNext) throw new Error('socket down');
        },
      });
      reconnect.start();
      await Promise.resolve();
      await Promise.resolve();
      expect(opens).toBe(1);

      reconnect.noteClose({ code: 1006, reason: '' });
      await vi.advanceTimersByTimeAsync(999);
      expect(opens).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(opens).toBe(2);

      failNext = true;
      reconnect.noteClose({ code: 1006, reason: '' });
      await vi.advanceTimersByTimeAsync(1000);
      expect(opens).toBe(3);
      await vi.advanceTimersByTimeAsync(1999);
      expect(opens).toBe(3);
      failNext = false;
      await vi.advanceTimersByTimeAsync(1);
      expect(opens).toBe(4);

      reconnect.noteClose({ code: 1006, reason: '' });
      reconnect.wake();
      await Promise.resolve();
      await Promise.resolve();
      expect(opens).toBe(5);

      reconnect.noteClose({ code: 4001, reason: 'not_a_device' });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(opens).toBe(5);

      reconnect.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not reconnect after stop', async () => {
    vi.useFakeTimers();
    try {
      let opens = 0;
      const reconnect = createIntercomReconnect({
        open: async () => { opens += 1; },
      });
      reconnect.start();
      await Promise.resolve();
      await Promise.resolve();
      reconnect.stop();
      reconnect.noteClose({ code: 1006, reason: '' });
      reconnect.wake();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(opens).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not warn when an in-flight open rejects after stop', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let rejectOpen: ((error: Error) => void) | null = null;
    const reconnect = createIntercomReconnect({
      open: () => new Promise<void>((_resolve, reject) => {
        rejectOpen = reject;
      }),
    });

    reconnect.start();
    expect(rejectOpen).not.toBeNull();
    reconnect.stop();
    rejectOpen!(new Error('intercom signaling connection failed'));
    await Promise.resolve();
    await Promise.resolve();

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
