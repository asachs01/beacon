/**
 * WebSocket client for Pop In and Call signaling.
 *
 * Speaks the Beacon relay protocol and nothing else. It does not call
 * getUserMedia, open an RTCPeerConnection, or render a call screen.
 * Pass `peerConnectionConfig` from `./ice` to a future peer connection.
 * With no STUN URLs that config is host candidates only (LAN).
 */

import { withDeviceSession } from '../api/device-session';
import { sanitizeStunUrls } from './ice';
import {
  CALL_ID_RE,
  DEVICE_ID_RE,
  INTERCOM_SOCKET_PATH,
  MAX_ICE_CHARS,
  MAX_SDP_CHARS,
  type IceCandidateSignal,
  type IntercomClientMessage,
  type IntercomScreen,
  type IntercomServerMessage,
} from './messages';

const SERVER_TYPES = new Set([
  'hello',
  'invite',
  'ringing',
  'accept',
  'decline',
  'hangup',
  'offer',
  'answer',
  'ice',
  'error',
]);

interface SignalingSocketEvent {
  data?: unknown;
  code?: number;
  reason?: string;
}

interface SignalingSocket {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: SignalingSocketEvent) => void): void;
}

export interface SignalingClientOptions {
  url: string;
  WebSocketImpl?: new (url: string) => SignalingSocket;
  onMessage?: (message: IntercomServerMessage) => void;
  onClose?: (info: { code: number; reason: string }) => void;
}

export interface SignalingClient {
  connect(): Promise<void>;
  close(): void;
  readonly deviceId: string | null;
  readonly stunUrls: readonly string[];
  readonly screen: IntercomScreen;
  invite(callId: string, targetDeviceId: string, dropIn?: boolean): boolean;
  accept(callId: string): boolean;
  decline(callId: string): boolean;
  hangup(callId: string): boolean;
  offer(callId: string, sdp: string): boolean;
  answer(callId: string, sdp: string): boolean;
  ice(callId: string, candidate: IceCandidateSignal): boolean;
}

export function intercomWebSocketUrl(httpOrigin: string): string {
  const trimmed = httpOrigin.replace(/\/$/, '');
  const wsOrigin = trimmed.replace(/^http/i, 'ws');
  return withDeviceSession(`${wsOrigin}${INTERCOM_SOCKET_PATH}`);
}

export function newCallId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid && CALL_ID_RE.test(uuid)) return uuid;
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let id = 'c';
  for (const byte of bytes) id += byte.toString(16).padStart(2, '0');
  return id;
}

export function createSignalingClient(options: SignalingClientOptions): SignalingClient {
  let socket: SignalingSocket | null = null;
  let deviceId: string | null = null;
  let stunUrls: readonly string[] = [];
  let screen: IntercomScreen = { allowPopIn: false, cameraEnabled: false, kid: false, showCallButton: true };
  let opened = false;

  function emitMessage(message: IntercomServerMessage) {
    if (message.type === 'hello') {
      deviceId = typeof message.deviceId === 'string' ? message.deviceId : deviceId;
      stunUrls = sanitizeStunUrls(message.stunUrls);
      const reported = message.screen;
      screen = {
        allowPopIn: reported?.allowPopIn === true,
        cameraEnabled: reported?.cameraEnabled === true,
        kid: reported?.kid === true,
        showCallButton: reported?.showCallButton !== false,
      };
    }
    options.onMessage?.(message);
  }

  function send(message: IntercomClientMessage): boolean {
    if (!socket || socket.readyState !== 1) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  return {
    get deviceId() { return deviceId; },
    get stunUrls() { return stunUrls; },
    get screen() { return screen; },
    connect() {
      if (socket) return Promise.reject(new Error('intercom signaling is already open'));
      const Impl = options.WebSocketImpl ?? (WebSocket as unknown as new (url: string) => SignalingSocket);
      const ws = new Impl(withDeviceSession(options.url));
      socket = ws;
      ws.addEventListener('message', (event) => {
        if (typeof event.data !== 'string') return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!isServerMessage(parsed)) return;
        emitMessage(parsed);
      });
      ws.addEventListener('close', (event) => {
        opened = false;
        if (socket === ws) socket = null;
        options.onClose?.({ code: event.code ?? 1000, reason: event.reason ?? '' });
      });
      return new Promise<void>((resolve, reject) => {
        ws.addEventListener('open', () => {
          opened = true;
          resolve();
        });
        ws.addEventListener('error', () => {
          if (!opened) reject(new Error('intercom signaling connection failed'));
        });
      });
    },
    close() {
      socket?.close(1000, 'hangup');
      socket = null;
    },
    invite(callId, targetDeviceId, dropIn = false) {
      if (!CALL_ID_RE.test(callId) || !DEVICE_ID_RE.test(targetDeviceId)) return false;
      return send({ type: 'invite', callId, targetDeviceId, dropIn: dropIn === true });
    },
    accept(callId) {
      if (!CALL_ID_RE.test(callId)) return false;
      return send({ type: 'accept', callId });
    },
    decline(callId) {
      if (!CALL_ID_RE.test(callId)) return false;
      return send({ type: 'decline', callId });
    },
    hangup(callId) {
      if (!CALL_ID_RE.test(callId)) return false;
      return send({ type: 'hangup', callId });
    },
    offer(callId, sdp) {
      if (!CALL_ID_RE.test(callId) || !validSdp(sdp)) return false;
      return send({ type: 'offer', callId, sdp });
    },
    answer(callId, sdp) {
      if (!CALL_ID_RE.test(callId) || !validSdp(sdp)) return false;
      return send({ type: 'answer', callId, sdp });
    },
    ice(callId, candidate) {
      if (!CALL_ID_RE.test(callId)) return false;
      const normalized = normalizeCandidate(candidate);
      if (!normalized) return false;
      return send({ type: 'ice', callId, candidate: normalized });
    },
  };
}

function validSdp(sdp: string): boolean {
  return typeof sdp === 'string' && sdp.length > 0 && sdp.length <= MAX_SDP_CHARS && !sdp.includes('\0');
}

function normalizeCandidate(value: IceCandidateSignal): IceCandidateSignal | null {
  if (!value || typeof value !== 'object') return null;
  let candidate: string | null = null;
  if (value.candidate != null) {
    if (typeof value.candidate !== 'string') return null;
    if (value.candidate.length === 0 || value.candidate.length > MAX_ICE_CHARS || value.candidate.includes('\0')) return null;
    candidate = value.candidate;
  }
  let sdpMid: string | null = null;
  if (value.sdpMid != null) {
    if (typeof value.sdpMid !== 'string' || value.sdpMid.length > 32) return null;
    sdpMid = value.sdpMid;
  }
  let sdpMLineIndex: number | null = null;
  if (value.sdpMLineIndex != null) {
    if (!Number.isInteger(value.sdpMLineIndex) || value.sdpMLineIndex < 0 || value.sdpMLineIndex > 64) return null;
    sdpMLineIndex = value.sdpMLineIndex;
  }
  return { candidate, sdpMid, sdpMLineIndex };
}

function isServerMessage(value: unknown): value is IntercomServerMessage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const type = (value as { type?: unknown }).type;
  return typeof type === 'string' && SERVER_TYPES.has(type);
}
