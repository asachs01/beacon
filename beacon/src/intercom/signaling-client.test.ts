import { afterEach, describe, expect, it, vi } from 'vitest';
import { setDeviceSessionToken } from '../api/device-session';
import { createSignalingClient, intercomWebSocketUrl, newCallId } from './signaling-client';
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
    FakeSocket.latest = null;
  });

  it('builds a device-session websocket URL and does not call getUserMedia', async () => {
    const getUserMedia = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    setDeviceSessionToken('native-token');
    expect(intercomWebSocketUrl('https://tablet.local/')).toBe(
      'wss://tablet.local/beacon-ws/intercom?session=native-token',
    );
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
        popInAllowFrom: [B, 'not-a-device'],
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
    expect(client.popInAllowFrom).toEqual([B]);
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
});
