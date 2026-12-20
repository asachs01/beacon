import { describe, expect, it } from 'vitest';
import { createIntercomHub } from '../../lib/intercom-signaling.cjs';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const C = 'c'.repeat(32);
const TOKEN_HASH = 'ab'.repeat(32);

interface FakeSocket {
  sent: Array<Record<string, unknown>>;
  readyState: number;
  closeCode: number;
  closeReason: string;
  send(data: string): void;
  on(event: string, fn: (...args: unknown[]) => void): void;
  emit(event: string, ...args: unknown[]): void;
  close(code?: number, reason?: string): void;
}

function fakeSocket(): FakeSocket {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const socket: FakeSocket = {
    sent: [],
    readyState: 1,
    closeCode: 0,
    closeReason: '',
    send(data: string) {
      socket.sent.push(JSON.parse(data) as Record<string, unknown>);
    },
    on(event, fn) {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
    },
    emit(event, ...args) {
      for (const fn of listeners.get(event) ?? []) fn(...args);
    },
    close(code = 1000, reason = '') {
      socket.readyState = 3;
      socket.closeCode = code;
      socket.closeReason = reason;
      socket.emit('close');
    },
  };
  return socket;
}

function device(id: string, label: string, extra: Record<string, unknown> = {}) {
  return { id, label, kind: 'device', ...extra };
}

function send(socket: FakeSocket, message: Record<string, unknown>) {
  socket.emit('message', Buffer.from(JSON.stringify(message)), false);
}

function ofType(socket: FakeSocket, type: string) {
  return socket.sent.filter((message) => message.type === type);
}

describe('intercom signaling hub', () => {
  it('refuses access tokens and does not keep the session token hash', () => {
    const hub = createIntercomHub();
    const tokenSocket = fakeSocket();
    const refused = hub.attach(tokenSocket, { id: C, label: 'Automation', kind: 'token' });
    expect(refused).toEqual({ ok: false, code: 'not_a_device' });
    expect(tokenSocket.closeCode).toBe(4001);
    expect(tokenSocket.sent).toEqual([]);

    const socket = fakeSocket();
    hub.attach(socket, device(A, 'Kitchen', { tokenHash: TOKEN_HASH }));
    expect(JSON.stringify(socket.sent)).not.toContain(TOKEN_HASH);
    expect(socket.sent[0]).toMatchObject({
      type: 'hello',
      deviceId: A,
      label: 'Kitchen',
      stunUrls: [],
      screen: { allowPopIn: false, cameraEnabled: true, kid: false },
    });
  });

  it('routes invite, SDP, and ICE only to the other device in the call', () => {
    const hub = createIntercomHub();
    const kitchen = fakeSocket();
    const den = fakeSocket();
    const hall = fakeSocket();
    hub.attach(kitchen, device(A, 'Kitchen'));
    hub.attach(den, device(B, 'Den'));
    hub.attach(hall, device(C, 'Hall'));

    const secret = 'v=0 beacon-sdp-marker';
    send(kitchen, {
      type: 'invite',
      callId: 'call-route',
      targetDeviceId: B,
      dropIn: false,
      fromDeviceId: C,
      sdp: secret,
    });

    expect(ofType(den, 'invite')).toEqual([{
      type: 'invite',
      callId: 'call-route',
      fromDeviceId: A,
      fromLabel: 'Kitchen',
      dropIn: false,
    }]);
    expect(JSON.stringify(hall.sent)).not.toContain(secret);
    expect(ofType(hall, 'invite')).toEqual([]);
    expect(ofType(kitchen, 'ringing')[0]).toMatchObject({
      type: 'ringing',
      callId: 'call-route',
      targetDeviceId: B,
      dropIn: false,
      popInDowngraded: false,
    });

    send(kitchen, { type: 'offer', callId: 'call-route', sdp: secret });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'not_in_call', callId: 'call-route' });
    expect(JSON.stringify(den.sent)).not.toContain(secret);
    expect(JSON.stringify(hall.sent)).not.toContain(secret);

    send(kitchen, { type: 'accept', callId: 'call-route' });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'not_in_call' });
    expect(ofType(den, 'accept')).toEqual([]);

    send(den, { type: 'accept', callId: 'call-route' });
    expect(ofType(kitchen, 'accept')[0]).toMatchObject({ type: 'accept', callId: 'call-route', fromDeviceId: B, dropIn: false });
    expect(ofType(hall, 'accept')).toEqual([]);

    send(kitchen, { type: 'offer', callId: 'call-route', sdp: secret, fromDeviceId: C });
    expect(ofType(den, 'offer')).toEqual([{ type: 'offer', callId: 'call-route', fromDeviceId: A, sdp: secret }]);
    expect(ofType(hall, 'offer')).toEqual([]);
    expect(ofType(kitchen, 'offer')).toEqual([]);

    send(den, { type: 'answer', callId: 'call-route', sdp: 'v=0 answer' });
    expect(ofType(kitchen, 'answer')).toEqual([{ type: 'answer', callId: 'call-route', fromDeviceId: B, sdp: 'v=0 answer' }]);
    expect(ofType(hall, 'answer')).toEqual([]);

    send(hall, {
      type: 'ice',
      callId: 'call-route',
      candidate: { candidate: 'candidate:from-hall', sdpMid: '0', sdpMLineIndex: 0 },
    });
    expect(ofType(hall, 'error').at(-1)).toMatchObject({ code: 'not_in_call' });
    expect(JSON.stringify(kitchen.sent)).not.toContain('from-hall');
    expect(JSON.stringify(den.sent)).not.toContain('from-hall');

    send(kitchen, {
      type: 'ice',
      callId: 'call-route',
      candidate: { candidate: 'candidate:from-kitchen', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'secret-ufrag' },
    });
    expect(ofType(den, 'ice')).toEqual([{
      type: 'ice',
      callId: 'call-route',
      fromDeviceId: A,
      candidate: { candidate: 'candidate:from-kitchen', sdpMid: '0', sdpMLineIndex: 0 },
    }]);
    expect(JSON.stringify(den.sent)).not.toContain('secret-ufrag');
    expect(ofType(hall, 'ice')).toEqual([]);
  });

  it('enforces kid, camera, and Allow Pop In before any Pop In reaches the other screen', () => {
    const state: Record<string, { allowPopIn?: boolean; cameraEnabled?: boolean; kid?: boolean }> = {
      [A]: { cameraEnabled: true },
      [B]: { cameraEnabled: true },
    };
    const hub = createIntercomHub({
      screenOf: (id: string) => state[id] || {},
      deviceExists: (id: string) => id === A || id === B,
    });
    const kitchen = fakeSocket();
    const den = fakeSocket();
    hub.attach(kitchen, device(A, 'Kitchen'));
    hub.attach(den, device(B, 'Den'));

    send(kitchen, { type: 'invite', callId: 'call-popin', targetDeviceId: B, dropIn: 'true' });
    expect(ofType(den, 'invite')[0]).toMatchObject({ dropIn: false });
    expect(ofType(kitchen, 'ringing')[0]).toMatchObject({ dropIn: false, popInDowngraded: false });
    send(den, { type: 'hangup', callId: 'call-popin' });

    send(kitchen, { type: 'invite', callId: 'call-popi2', targetDeviceId: B, dropIn: true });
    expect(ofType(den, 'invite').at(-1)).toMatchObject({ dropIn: false });
    expect(ofType(kitchen, 'ringing').at(-1)).toMatchObject({ dropIn: false, popInDowngraded: true });
    expect(JSON.stringify(ofType(den, 'invite').at(-1))).not.toContain('popInDowngraded');
    send(den, { type: 'decline', callId: 'call-popi2' });

    state[A] = { cameraEnabled: true, kid: true };
    send(kitchen, { type: 'invite', callId: 'call-kid01', targetDeviceId: B, dropIn: true });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'kid_cannot_pop_in', callId: 'call-kid01' });
    expect(ofType(den, 'invite').some((message) => message.callId === 'call-kid01')).toBe(false);
    send(kitchen, { type: 'invite', callId: 'call-kid02', targetDeviceId: B, dropIn: false });
    expect(ofType(den, 'invite').at(-1)).toMatchObject({ callId: 'call-kid02', dropIn: false });
    send(den, { type: 'decline', callId: 'call-kid02' });

    state[A] = { cameraEnabled: false, kid: false };
    send(kitchen, { type: 'invite', callId: 'call-cam01', targetDeviceId: B, dropIn: true });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'camera_off', callId: 'call-cam01' });
    expect(ofType(den, 'invite').some((message) => message.callId === 'call-cam01')).toBe(false);

    state[A] = { cameraEnabled: true };
    state[B] = { cameraEnabled: false, allowPopIn: true };
    send(kitchen, { type: 'invite', callId: 'call-cam02', targetDeviceId: B, dropIn: true });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'camera_off', callId: 'call-cam02' });
    expect(ofType(den, 'invite').some((message) => message.callId === 'call-cam02')).toBe(false);

    state[B] = { cameraEnabled: true, allowPopIn: true, kid: true };
    const again = fakeSocket();
    hub.attach(again, device(B, 'Den'));
    expect(again.sent[0]).toMatchObject({
      type: 'hello',
      screen: { allowPopIn: true, cameraEnabled: true, kid: true },
    });
    send(kitchen, { type: 'invite', callId: 'call-popi3', targetDeviceId: B, dropIn: true });
    expect(ofType(again, 'invite')[0]).toMatchObject({ dropIn: true, fromDeviceId: A });
    expect(ofType(kitchen, 'accept')[0]).toMatchObject({ type: 'accept', callId: 'call-popi3', dropIn: true });

    const video = 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n';
    send(kitchen, { type: 'offer', callId: 'call-popi3', sdp: video });
    expect(ofType(again, 'offer')[0]).toMatchObject({ sdp: video });
    state[A] = { cameraEnabled: false };
    send(kitchen, { type: 'offer', callId: 'call-popi3', sdp: video });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'camera_off', callId: 'call-popi3' });
    expect(ofType(again, 'offer')).toHaveLength(1);

    send(kitchen, {
      type: 'ice',
      callId: 'call-popi3',
      candidate: { candidate: 'candidate:1 1 UDP 1 10.0.0.8 9 typ relay', sdpMid: '0', sdpMLineIndex: 0 },
    });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'relay_forbidden' });
    expect(JSON.stringify(again.sent)).not.toContain('typ relay');

    send(kitchen, { type: 'hangup', callId: 'call-popi3' });
    state[A] = { cameraEnabled: true, kid: false };
    state[B] = { cameraEnabled: false, allowPopIn: true, kid: true };
    send(kitchen, { type: 'invite', callId: 'call-popi4', targetDeviceId: B, dropIn: true });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'camera_off', callId: 'call-popi4' });
    expect(ofType(again, 'invite').some((message) => message.callId === 'call-popi4')).toBe(false);
    state[B] = { cameraEnabled: true, allowPopIn: false, kid: true };
    send(kitchen, { type: 'invite', callId: 'call-popi5', targetDeviceId: B, dropIn: true });
    expect(ofType(again, 'invite').at(-1)).toMatchObject({ callId: 'call-popi5', dropIn: false });
    expect(ofType(kitchen, 'ringing').at(-1)).toMatchObject({ dropIn: false, popInDowngraded: true });
    send(again, { type: 'decline', callId: 'call-popi5' });
    send(kitchen, { type: 'invite', callId: 'call-unknown', targetDeviceId: C, dropIn: false });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'unknown_device', callId: 'call-unknown' });
    expect(hub.callCount()).toBe(0);
  });

  it('rate limits per device across reconnects and drops oversized messages', () => {
    let now = 1_000;
    const hub = createIntercomHub({
      now: () => now,
      maxPerWindow: 2,
      windowMs: 10_000,
      maxMessageBytes: 512,
    });
    const kitchen = fakeSocket();
    const den = fakeSocket();
    hub.attach(kitchen, device(A, 'Kitchen'));
    hub.attach(den, device(B, 'Den'));
    const before = den.sent.length;

    send(kitchen, { type: 'invite', callId: 'call-rate1', targetDeviceId: B });
    send(kitchen, { type: 'invite', callId: 'call-rate2', targetDeviceId: C });
    send(kitchen, { type: 'invite', callId: 'call-rate3', targetDeviceId: B });
    expect(ofType(kitchen, 'error').map((message) => message.code)).toContain('rate_limited');
    expect(ofType(den, 'invite')).toHaveLength(1);
    expect(den.sent.length).toBe(before + 1);

    const replaced = fakeSocket();
    hub.attach(replaced, device(A, 'Kitchen'));
    send(replaced, { type: 'invite', callId: 'call-rate4', targetDeviceId: B });
    expect(ofType(replaced, 'error').at(-1)).toMatchObject({ code: 'rate_limited' });
    expect(ofType(den, 'invite')).toHaveLength(1);

    now += 10_000;
    hub.poll();
    send(replaced, { type: 'invite', callId: 'call-rate5', targetDeviceId: C });
    expect(ofType(replaced, 'error').at(-1)).toMatchObject({ code: 'target_offline', callId: 'call-rate5' });

    const bulky = fakeSocket();
    hub.attach(bulky, device(C, 'Hall'));
    bulky.emit('message', Buffer.alloc(513, 0x61), false);
    expect(ofType(bulky, 'error').at(-1)).toMatchObject({ code: 'message_too_large' });
    bulky.emit('message', Buffer.from('not-json'), true);
    expect(ofType(bulky, 'error').at(-1)).toMatchObject({ code: 'invalid_message' });
    expect(ofType(den, 'offer')).toEqual([]);
    expect(ofType(den, 'ice')).toEqual([]);
  });

  it('ends a ringing call at the ring deadline and notifies both devices', () => {
    let now = 5_000;
    const hub = createIntercomHub({ now: () => now, ringMs: 30_000 });
    const kitchen = fakeSocket();
    const den = fakeSocket();
    hub.attach(kitchen, device(A, 'Kitchen'));
    hub.attach(den, device(B, 'Den'));
    send(kitchen, { type: 'invite', callId: 'call-timer', targetDeviceId: B });
    now = 34_999;
    hub.poll();
    expect(hub.callCount()).toBe(1);
    now = 35_000;
    hub.poll();
    expect(hub.callCount()).toBe(0);
    expect(ofType(kitchen, 'hangup').at(-1)).toMatchObject({ callId: 'call-timer', reason: 'timeout', fromDeviceId: null });
    expect(ofType(den, 'hangup').at(-1)).toMatchObject({ callId: 'call-timer', reason: 'timeout' });
  });

  it('tells the other device when a peer disconnects and does not leave the call open', () => {
    const hub = createIntercomHub();
    const kitchen = fakeSocket();
    const den = fakeSocket();
    hub.attach(kitchen, device(A, 'Kitchen'));
    hub.attach(den, device(B, 'Den'));
    send(kitchen, { type: 'invite', callId: 'call-drop', targetDeviceId: B });
    hub.disconnect(A);
    expect(ofType(den, 'hangup').at(-1)).toMatchObject({ callId: 'call-drop', reason: 'disconnect', fromDeviceId: A });
    expect(hub.callCount()).toBe(0);
    expect(hub.peerCount()).toBe(1);
  });

  it('lets a caller open an outbound mesh to several rooms while keeping callees single-call', () => {
    const hub = createIntercomHub({
      deviceExists: (id: string) => id === A || id === B || id === C,
    });
    const kitchen = fakeSocket();
    const den = fakeSocket();
    const hall = fakeSocket();
    hub.attach(kitchen, device(A, 'Kitchen'));
    hub.attach(den, device(B, 'Den'));
    hub.attach(hall, device(C, 'Hall'));

    send(kitchen, { type: 'invite', callId: 'call-mesh1', targetDeviceId: B, dropIn: false });
    send(kitchen, { type: 'invite', callId: 'call-mesh2', targetDeviceId: C, dropIn: false });
    expect(ofType(den, 'invite')).toHaveLength(1);
    expect(ofType(hall, 'invite')).toHaveLength(1);
    expect(hub.callCount()).toBe(2);
    expect(ofType(kitchen, 'error').some((message) => message.code === 'busy')).toBe(false);

    send(den, { type: 'invite', callId: 'call-busy1', targetDeviceId: C, dropIn: false });
    expect(ofType(den, 'error').at(-1)).toMatchObject({ code: 'busy', callId: 'call-busy1' });
    expect(ofType(hall, 'invite')).toHaveLength(1);

    send(hall, { type: 'decline', callId: 'call-mesh2' });
    expect(hub.callCount()).toBe(1);
    expect(ofType(kitchen, 'decline').at(-1)).toMatchObject({ callId: 'call-mesh2' });
    expect(ofType(den, 'invite')).toHaveLength(1);

    send(kitchen, { type: 'hangup', callId: 'call-mesh1' });
    expect(hub.callCount()).toBe(0);
  });

  it('caps outbound mesh size and still marks a mesh caller busy as a callee', () => {
    const extra = ['c', 'd', 'e', 'f'].map((ch) => ch.repeat(32));
    const hub = createIntercomHub({
      deviceExists: (id: string) => id === A || id === B || extra.includes(id),
    });
    const kitchen = fakeSocket();
    hub.attach(kitchen, device(A, 'Kitchen'));
    const peers = [B, ...extra].map((id, index) => {
      const socket = fakeSocket();
      hub.attach(socket, device(id, `Room${index}`));
      return socket;
    });
    for (let i = 0; i < 4; i += 1) {
      send(kitchen, {
        type: 'invite',
        callId: `call-cap${i}`,
        targetDeviceId: [B, ...extra][i],
        dropIn: false,
      });
    }
    expect(hub.callCount()).toBe(4);
    send(kitchen, {
      type: 'invite',
      callId: 'call-cap4',
      targetDeviceId: extra[3],
      dropIn: false,
    });
    expect(ofType(kitchen, 'error').at(-1)).toMatchObject({ code: 'busy', callId: 'call-cap4' });
    expect(hub.callCount()).toBe(4);

    send(peers[0], { type: 'invite', callId: 'call-to-kit', targetDeviceId: A, dropIn: false });
    expect(ofType(peers[0], 'error').at(-1)).toMatchObject({ code: 'busy', callId: 'call-to-kit' });
  });

  it('relays a recvonly video answer from a camera-off screen and rejects sendrecv', () => {
    const hub = createIntercomHub({
      screenOf: (id: string) => (id === A ? { cameraEnabled: true } : { cameraEnabled: false }),
      deviceExists: (id: string) => id === A || id === B,
    });
    const kitchen = fakeSocket();
    const den = fakeSocket();
    hub.attach(kitchen, device(A, 'Kitchen'));
    hub.attach(den, device(B, 'Den'));
    send(kitchen, { type: 'invite', callId: 'call-recv1', targetDeviceId: B, dropIn: false });
    send(den, { type: 'accept', callId: 'call-recv1' });
    const offer = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n';
    send(kitchen, { type: 'offer', callId: 'call-recv1', sdp: offer });
    expect(ofType(den, 'offer').at(-1)).toMatchObject({ sdp: offer });
    const answer = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=recvonly\r\n';
    send(den, { type: 'answer', callId: 'call-recv1', sdp: answer });
    expect(ofType(den, 'error').some((message) => message.code === 'camera_off')).toBe(false);
    expect(ofType(kitchen, 'answer').at(-1)).toMatchObject({ sdp: answer });
    const inactive = 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=inactive\r\n';
    send(den, { type: 'answer', callId: 'call-recv1', sdp: inactive });
    expect(ofType(kitchen, 'answer').at(-1)).toMatchObject({ sdp: inactive });
    const sending = 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendrecv\r\n';
    send(den, { type: 'answer', callId: 'call-recv1', sdp: sending });
    expect(ofType(den, 'error').at(-1)).toMatchObject({ code: 'camera_off', callId: 'call-recv1' });
    expect(ofType(kitchen, 'answer').some((message) => message.sdp === sending)).toBe(false);
  });
});
