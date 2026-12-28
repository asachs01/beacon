'use strict';

/**
 * Pop In and Call signaling hub.
 *
 * Paired device sessions only. Access tokens are refused. Each message is
 * rebuilt and sent to the other party of that call; SDP and ICE are never
 * written to disk and never sent to a third device. Media does not pass
 * through this process.
 *
 * Pop In is a flag on invite. The add-on allows it only when the caller is
 * not a kid screen, both screens have the camera on, and the callee has
 * Allow Pop In on. Otherwise a kid or a closed camera is rejected, and an
 * Allow Pop In that is off becomes an ordinary ring. The callee is not told
 * that a Pop In was attempted.
 *
 * A caller may open a small outbound mesh (up to MAX_OUTBOUND_CALLS peers)
 * so one display can ring several rooms at once. Each callee is still limited
 * to a single call; a device that is already a callee cannot place outbound
 * invites until that call ends.
 */

const { cleanLabel } = require('./device-sessions.cjs');
const { candidateDisposition, sanitizeStunUrls, sdpDisposition, sdpHasActiveVideo } = require('./intercom-ice.cjs');
const { DEVICE_ID_RE, normalizeScreen } = require('./intercom-policy.cjs');

const MAX_MESSAGE_BYTES = 16 * 1024;
const MAX_PER_WINDOW = 40;
const WINDOW_MS = 10 * 1000;
const RING_MS = 30 * 1000;
const MAX_SDP_CHARS = 12_000;
const MAX_ICE_CHARS = 2_000;
const MAX_OUTBOUND_CALLS = 4;
const CALL_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

function createIntercomHub(options = {}) {
  const now = options.now || (() => Date.now());
  const maxMessageBytes = options.maxMessageBytes ?? MAX_MESSAGE_BYTES;
  const maxPerWindow = options.maxPerWindow ?? MAX_PER_WINDOW;
  const windowMs = options.windowMs ?? WINDOW_MS;
  const ringMs = options.ringMs ?? RING_MS;
  const stunUrls = options.stunUrls || (() => []);
  const screenOf = options.screenOf || (() => ({}));
  const deviceExists = options.deviceExists || (() => true);

  const peers = new Map();
  const calls = new Map();
  const rates = new Map();

  function send(ws, message) {
    if (!ws) return;
    if (typeof ws.readyState === 'number' && ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(message));
    } catch { /* socket is closing */ }
  }

  function peerSession(session) {
    return {
      id: session.id,
      label: cleanLabel(session.label, 'Beacon'),
      kind: session.kind === 'token' ? 'token' : 'device',
    };
  }

  function attach(ws, session) {
    if (!session || session.kind === 'token' || typeof session.id !== 'string' || !DEVICE_ID_RE.test(session.id)) {
      try { ws.close(4001, 'not_a_device'); } catch { /* already gone */ }
      return { ok: false, code: 'not_a_device' };
    }
    const stored = peerSession(session);
    const previous = peers.get(stored.id);
    if (previous) {
      peers.delete(stored.id);
      endCallsFor(stored.id, 'disconnect');
      try { previous.ws.close(4002, 'replaced'); } catch { /* already gone */ }
    }
    const conn = { ws, session: stored };
    peers.set(stored.id, conn);
    ws.on('message', (data, isBinary) => onMessage(conn, data, isBinary));
    ws.on('close', () => onClose(conn));
    send(ws, {
      type: 'hello',
      deviceId: stored.id,
      label: stored.label,
      stunUrls: sanitizeStunUrls(stunUrls()),
      screen: screen(stored.id),
    });
    return { ok: true };
  }

  function screen(deviceId) {
    return normalizeScreen(screenOf(deviceId));
  }

  function reflexiveAllowed() {
    return sanitizeStunUrls(stunUrls()).length > 0;
  }

  function onClose(conn) {
    if (peers.get(conn.session.id) !== conn) return;
    peers.delete(conn.session.id);
    endCallsFor(conn.session.id, 'disconnect');
  }

  function disconnect(deviceId) {
    const conn = peers.get(deviceId);
    if (!conn) return;
    try { conn.ws.close(4003, 'revoked'); } catch { /* already gone */ }
    onClose(conn);
  }

  function endCallsFor(deviceId, reason) {
    for (const call of [...calls.values()]) {
      if (call.callerId === deviceId || call.calleeId === deviceId) {
        finish(call, {
          type: 'hangup',
          callId: call.id,
          fromDeviceId: deviceId,
          reason,
        });
      }
    }
  }

  function finish(call, message) {
    if (!calls.has(call.id)) return;
    calls.delete(call.id);
    const caller = peers.get(call.callerId);
    const callee = peers.get(call.calleeId);
    if (caller) send(caller.ws, message);
    if (callee && callee !== caller) send(callee.ws, message);
  }

  function poll() {
    const t = now();
    for (const call of [...calls.values()]) {
      if (call.state === 'ringing' && call.deadline != null && t >= call.deadline) {
        finish(call, {
          type: 'hangup',
          callId: call.id,
          fromDeviceId: null,
          reason: 'timeout',
        });
      }
    }
    for (const [id, stamps] of rates) {
      const fresh = stamps.filter((stamp) => t - stamp < windowMs);
      if (fresh.length === 0 && !peers.has(id)) rates.delete(id);
      else rates.set(id, fresh);
    }
  }

  function takeSlot(deviceId) {
    const t = now();
    const fresh = (rates.get(deviceId) || []).filter((stamp) => t - stamp < windowMs);
    if (fresh.length >= maxPerWindow) {
      rates.set(deviceId, fresh);
      return false;
    }
    fresh.push(t);
    rates.set(deviceId, fresh);
    return true;
  }

  function onMessage(conn, data, isBinary) {
    if (!takeSlot(conn.session.id)) {
      send(conn.ws, { type: 'error', code: 'rate_limited' });
      return;
    }
    if (isBinary) {
      send(conn.ws, { type: 'error', code: 'invalid_message' });
      return;
    }
    if (byteLength(data) > maxMessageBytes) {
      send(conn.ws, { type: 'error', code: 'message_too_large' });
      return;
    }
    let payload;
    try {
      payload = JSON.parse(asText(data));
    } catch {
      send(conn.ws, { type: 'error', code: 'invalid_message' });
      return;
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.type !== 'string') {
      send(conn.ws, { type: 'error', code: 'invalid_message' });
      return;
    }
    handle(conn, payload);
  }

  function handle(conn, msg) {
    switch (msg.type) {
      case 'invite':
        handleInvite(conn, msg);
        break;
      case 'accept':
        handleAccept(conn, msg);
        break;
      case 'decline':
        handleDecline(conn, msg);
        break;
      case 'hangup':
        handleHangup(conn, msg);
        break;
      case 'offer':
      case 'answer':
        handleSdp(conn, msg);
        break;
      case 'ice':
        handleIce(conn, msg);
        break;
      default:
        send(conn.ws, { type: 'error', code: 'invalid_message', ...callIdField(msg.callId) });
    }
  }

  function handleInvite(conn, msg) {
    const callId = msg.callId;
    const targetId = msg.targetDeviceId;
    if (!CALL_ID_RE.test(callId || '') || !DEVICE_ID_RE.test(targetId || '')) {
      send(conn.ws, { type: 'error', code: 'invalid_message', ...callIdField(callId) });
      return;
    }
    if (targetId === conn.session.id) {
      send(conn.ws, { type: 'error', code: 'invalid_target', callId });
      return;
    }
    if (calls.has(callId)) {
      send(conn.ws, { type: 'error', code: 'call_id_taken', callId });
      return;
    }
    if (calleeInCall(conn.session.id) || outboundCallCount(conn.session.id) >= MAX_OUTBOUND_CALLS) {
      send(conn.ws, { type: 'error', code: 'busy', callId });
      return;
    }
    const requestedDropIn = msg.dropIn === true;
    const callerScreen = screen(conn.session.id);
    if (requestedDropIn && callerScreen.kid) {
      send(conn.ws, { type: 'error', code: 'kid_cannot_pop_in', callId });
      return;
    }
    if (requestedDropIn && !callerScreen.cameraEnabled) {
      send(conn.ws, { type: 'error', code: 'camera_off', callId });
      return;
    }
    if (deviceExists(targetId) !== true) {
      send(conn.ws, { type: 'error', code: 'unknown_device', callId });
      return;
    }
    const target = peers.get(targetId);
    if (!target) {
      send(conn.ws, { type: 'error', code: 'target_offline', callId });
      return;
    }
    if (anyCall(targetId)) {
      send(conn.ws, { type: 'error', code: 'busy', callId });
      return;
    }
    const targetScreen = screen(targetId);
    if (requestedDropIn && !targetScreen.cameraEnabled) {
      send(conn.ws, { type: 'error', code: 'camera_off', callId });
      return;
    }
    const dropIn = requestedDropIn && targetScreen.allowPopIn === true;
    const call = {
      id: callId,
      callerId: conn.session.id,
      calleeId: targetId,
      state: dropIn ? 'open' : 'ringing',
      dropIn,
      deadline: dropIn ? null : now() + ringMs,
    };
    calls.set(callId, call);
    send(target.ws, {
      type: 'invite',
      callId,
      fromDeviceId: conn.session.id,
      fromLabel: conn.session.label,
      dropIn,
    });
    send(conn.ws, {
      type: 'ringing',
      callId,
      targetDeviceId: targetId,
      dropIn,
      popInDowngraded: requestedDropIn && !dropIn,
    });
    if (dropIn) {
      send(conn.ws, {
        type: 'accept',
        callId,
        fromDeviceId: targetId,
        dropIn: true,
      });
    }
  }

  function handleAccept(conn, msg) {
    const call = participantCall(conn, msg.callId);
    if (!call) return;
    if (call.state !== 'ringing' || conn.session.id !== call.calleeId) {
      send(conn.ws, { type: 'error', code: 'not_in_call', callId: call.id });
      return;
    }
    call.state = 'open';
    call.deadline = null;
    const message = {
      type: 'accept',
      callId: call.id,
      fromDeviceId: conn.session.id,
      dropIn: false,
    };
    const caller = peers.get(call.callerId);
    const callee = peers.get(call.calleeId);
    if (caller) send(caller.ws, message);
    if (callee && callee !== caller) send(callee.ws, message);
  }

  function handleDecline(conn, msg) {
    const call = participantCall(conn, msg.callId);
    if (!call) return;
    if (call.state !== 'ringing' || conn.session.id !== call.calleeId) {
      send(conn.ws, { type: 'error', code: 'not_in_call', callId: call.id });
      return;
    }
    finish(call, {
      type: 'decline',
      callId: call.id,
      fromDeviceId: conn.session.id,
    });
  }

  function handleHangup(conn, msg) {
    const call = participantCall(conn, msg.callId);
    if (!call) return;
    finish(call, {
      type: 'hangup',
      callId: call.id,
      fromDeviceId: conn.session.id,
      reason: 'hangup',
    });
  }

  function handleSdp(conn, msg) {
    const call = openParticipantCall(conn, msg.callId);
    if (!call) return;
    const callerSendingOffer = msg.type === 'offer' && conn.session.id === call.callerId;
    const calleeSendingAnswer = msg.type === 'answer' && conn.session.id === call.calleeId;
    if (!callerSendingOffer && !calleeSendingAnswer) {
      send(conn.ws, { type: 'error', code: 'invalid_message', callId: call.id });
      return;
    }
    if (typeof msg.sdp !== 'string' || msg.sdp.length === 0 || msg.sdp.length > MAX_SDP_CHARS || msg.sdp.includes('\0')) {
      send(conn.ws, { type: 'error', code: 'invalid_message', callId: call.id });
      return;
    }
    const iceCheck = sdpDisposition(msg.sdp, reflexiveAllowed());
    if (!iceCheck.ok) {
      send(conn.ws, { type: 'error', code: iceCheck.code, callId: call.id });
      return;
    }
    if (sdpHasActiveVideo(msg.sdp) && !screen(conn.session.id).cameraEnabled) {
      send(conn.ws, { type: 'error', code: 'camera_off', callId: call.id });
      return;
    }
    const other = otherPeer(call, conn.session.id);
    if (!other) {
      finish(call, { type: 'hangup', callId: call.id, fromDeviceId: conn.session.id, reason: 'disconnect' });
      return;
    }
    send(other.ws, {
      type: msg.type,
      callId: call.id,
      fromDeviceId: conn.session.id,
      sdp: msg.sdp,
    });
  }

  function handleIce(conn, msg) {
    const call = openParticipantCall(conn, msg.callId);
    if (!call) return;
    const candidate = normalizeCandidate(msg.candidate);
    if (!candidate) {
      send(conn.ws, { type: 'error', code: 'invalid_message', callId: call.id });
      return;
    }
    const iceCheck = candidateDisposition(candidate.candidate, reflexiveAllowed());
    if (!iceCheck.ok) {
      send(conn.ws, { type: 'error', code: iceCheck.code, callId: call.id });
      return;
    }
    const other = otherPeer(call, conn.session.id);
    if (!other) {
      finish(call, { type: 'hangup', callId: call.id, fromDeviceId: conn.session.id, reason: 'disconnect' });
      return;
    }
    send(other.ws, {
      type: 'ice',
      callId: call.id,
      fromDeviceId: conn.session.id,
      candidate,
    });
  }

  function participantCall(conn, callId) {
    if (!CALL_ID_RE.test(callId || '')) {
      send(conn.ws, { type: 'error', code: 'invalid_message', ...callIdField(callId) });
      return null;
    }
    const call = calls.get(callId);
    if (!call || (call.callerId !== conn.session.id && call.calleeId !== conn.session.id)) {
      send(conn.ws, { type: 'error', code: 'not_in_call', callId });
      return null;
    }
    return call;
  }

  function openParticipantCall(conn, callId) {
    const call = participantCall(conn, callId);
    if (!call) return null;
    if (call.state !== 'open') {
      send(conn.ws, { type: 'error', code: 'not_in_call', callId: call.id });
      return null;
    }
    return call;
  }

  function otherPeer(call, deviceId) {
    const otherId = call.callerId === deviceId ? call.calleeId : call.callerId;
    return peers.get(otherId) || null;
  }

  function anyCall(deviceId) {
    for (const call of calls.values()) {
      if (call.callerId === deviceId || call.calleeId === deviceId) return call;
    }
    return null;
  }

  function calleeInCall(deviceId) {
    for (const call of calls.values()) {
      if (call.calleeId === deviceId) return call;
    }
    return null;
  }

  function outboundCallCount(deviceId) {
    let count = 0;
    for (const call of calls.values()) {
      if (call.callerId === deviceId) count += 1;
    }
    return count;
  }

  return {
    attach,
    poll,
    disconnect,
    peerCount: () => peers.size,
    callCount: () => calls.size,
  };
}

function callIdField(callId) {
  return CALL_ID_RE.test(callId || '') ? { callId } : {};
}

function normalizeCandidate(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  let candidate = null;
  if (value.candidate != null) {
    if (typeof value.candidate !== 'string') return null;
    if (value.candidate.length === 0 || value.candidate.length > MAX_ICE_CHARS || value.candidate.includes('\0')) return null;
    candidate = value.candidate;
  }
  let sdpMid = null;
  if (value.sdpMid != null) {
    if (typeof value.sdpMid !== 'string' || value.sdpMid.length > 32 || value.sdpMid.includes('\0')) return null;
    sdpMid = value.sdpMid;
  }
  let sdpMLineIndex = null;
  if (value.sdpMLineIndex != null) {
    if (!Number.isInteger(value.sdpMLineIndex) || value.sdpMLineIndex < 0 || value.sdpMLineIndex > 64) return null;
    sdpMLineIndex = value.sdpMLineIndex;
  }
  return { candidate, sdpMid, sdpMLineIndex };
}

function byteLength(data) {
  if (typeof data === 'string') return Buffer.byteLength(data);
  if (Buffer.isBuffer(data)) return data.length;
  if (Array.isArray(data)) return data.reduce((sum, part) => sum + byteLength(part), 0);
  if (data instanceof ArrayBuffer) return data.byteLength;
  return Buffer.byteLength(String(data));
}

function asText(data) {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  return String(data);
}

module.exports = {
  CALL_ID_RE,
  MAX_ICE_CHARS,
  MAX_MESSAGE_BYTES,
  MAX_OUTBOUND_CALLS,
  MAX_PER_WINDOW,
  MAX_SDP_CHARS,
  RING_MS,
  WINDOW_MS,
  createIntercomHub,
};
