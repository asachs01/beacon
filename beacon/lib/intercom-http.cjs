'use strict';

/**
 * Per-screen Pop In and Call settings, served by the Beacon add-on.
 *
 * GET  /beacon-api/intercom/config
 * PUT  /beacon-api/intercom/settings
 *      { deviceId?: string, allowPopIn?: boolean, cameraEnabled?: boolean, kid?: boolean, showCallButton?: boolean }
 *
 * A paired device reads its own screen. A kid screen cannot read or write
 * another screen, and cannot change its own kid flag. Another paired
 * device, and Home Assistant ingress, can mark a screen as a kid screen.
 * Allow Pop In and the camera can be turned on only by that screen.
 * A remote device or ingress can turn them off, and a remote true is 403.
 * Show Call button defaults to on and can be changed either way by that
 * screen or by another paired screen. Access tokens cannot read or write
 * a screen.
 */

const { sanitizeStunUrls } = require('./intercom-ice.cjs');
const { DEVICE_ID_RE, SCREEN_KEYS } = require('./intercom-policy.cjs');

const MAX_BODY_BYTES = 4 * 1024;
const BODY_KEYS = new Set(['deviceId', ...SCREEN_KEYS]);

async function handleIntercomApi(req, res, ctx) {
  const pathname = ctx.pathname;
  if (pathname !== '/beacon-api/intercom/config' && pathname !== '/beacon-api/intercom/settings') {
    return false;
  }
  if (pathname === '/beacon-api/intercom/config') {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method_not_allowed' });
      return true;
    }
    await handleGet(req, res, ctx);
    return true;
  }
  if (req.method !== 'PUT') {
    sendJson(res, 405, { error: 'method_not_allowed' });
    return true;
  }
  await handlePut(req, res, ctx);
  return true;
}

async function handleGet(req, res, ctx) {
  const actor = classify(ctx.auth);
  if (actor.kind === 'anonymous') {
    sendJson(res, 401, { error: 'pairing_required' });
    return;
  }
  const requested = queryDeviceId(ctx.url || req.url || '');
  if (actor.kind === 'token') {
    if (requested) {
      sendJson(res, 403, { error: 'device_session_required' });
      return;
    }
    sendJson(res, 200, configBody(ctx, null, null, false));
    return;
  }
  if (requested && !requestedOk(requested)) {
    sendJson(res, 400, { error: 'invalid_device' });
    return;
  }
  if (actor.kind === 'device') {
    const targetId = requested || actor.id;
    if (targetId !== actor.id && ctx.policy.screen(actor.id).kid) {
      sendJson(res, 403, { error: 'forbidden' });
      return;
    }
    if (targetId !== actor.id && !ctx.deviceExists(targetId)) {
      sendJson(res, 404, { error: 'device_not_found' });
      return;
    }
    sendJson(res, 200, configBody(
      ctx,
      targetId,
      ctx.policy.screen(targetId),
      ctx.policy.screen(actor.id).kid !== true,
    ));
    return;
  }
  if (!requested) {
    sendJson(res, 200, configBody(ctx, null, null, true));
    return;
  }
  if (!ctx.deviceExists(requested)) {
    sendJson(res, 404, { error: 'device_not_found' });
    return;
  }
  sendJson(res, 200, configBody(ctx, requested, ctx.policy.screen(requested), true));
}

async function handlePut(req, res, ctx) {
  const actor = classify(ctx.auth);
  if (actor.kind === 'anonymous') {
    sendJson(res, 401, { error: 'pairing_required' });
    return;
  }
  if (actor.kind === 'token') {
    sendJson(res, 403, { error: 'device_session_required' });
    return;
  }
  let payload;
  try {
    const raw = await collectBody(req, MAX_BODY_BYTES);
    payload = JSON.parse(raw.toString('utf8') || '{}');
  } catch (err) {
    sendJson(res, err && err.code === 'too_large' ? 413 : 400, { error: 'invalid_message' });
    return;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    sendJson(res, 400, { error: 'invalid_message' });
    return;
  }
  for (const key of Object.keys(payload)) {
    if (!BODY_KEYS.has(key)) {
      sendJson(res, 400, { error: 'invalid_message' });
      return;
    }
  }
  const patch = {};
  for (const key of SCREEN_KEYS) {
    if (payload[key] === undefined) continue;
    if (typeof payload[key] !== 'boolean') {
      sendJson(res, 400, { error: 'invalid_message' });
      return;
    }
    patch[key] = payload[key];
  }
  if (Object.keys(patch).length === 0) {
    sendJson(res, 400, { error: 'invalid_message' });
    return;
  }
  const requested = typeof payload.deviceId === 'string' ? payload.deviceId : '';
  let targetId = '';
  if (actor.kind === 'device') {
    targetId = requested || actor.id;
    if (!requestedOk(targetId)) {
      sendJson(res, 400, { error: 'invalid_device' });
      return;
    }
    const selfKid = ctx.policy.screen(actor.id).kid === true;
    if (targetId !== actor.id) {
      if (selfKid) {
        sendJson(res, 403, { error: 'forbidden' });
        return;
      }
    } else if (Object.prototype.hasOwnProperty.call(patch, 'kid')) {
      sendJson(res, 403, { error: 'forbidden' });
      return;
    }
  } else {
    targetId = requested;
    if (!requestedOk(targetId)) {
      sendJson(res, 400, { error: 'invalid_device' });
      return;
    }
  }
  if (!ctx.deviceExists(targetId)) {
    sendJson(res, 404, { error: 'device_not_found' });
    return;
  }
  // Turning these on is that screen's own act. A remote true is refused
  // even when the value is already on, so another device cannot re-enable
  // Pop In or the camera after turning them off.
  const remote = actor.kind !== 'device' || targetId !== actor.id;
  if (remote && (patch.allowPopIn === true || patch.cameraEnabled === true)) {
    sendJson(res, 403, { error: 'forbidden' });
    return;
  }
  const saved = await ctx.policy.update(targetId, patch);
  if (!saved.ok) {
    sendJson(res, 400, { error: saved.error || 'invalid_message' });
    return;
  }
  sendJson(res, 200, { ok: true, deviceId: targetId, screen: saved.screen });
}

function classify(auth) {
  if (!auth || !auth.ok) return { kind: 'anonymous' };
  if (auth.via === 'ingress') return { kind: 'ingress' };
  if (!auth.session || auth.session.kind === 'token') return { kind: 'token' };
  if (typeof auth.session.id !== 'string' || !DEVICE_ID_RE.test(auth.session.id)) return { kind: 'anonymous' };
  return { kind: 'device', id: auth.session.id };
}

function configBody(ctx, deviceId, screen, canEditOthers) {
  return {
    stunUrls: sanitizeStunUrls(ctx.stunUrls),
    deviceId,
    screen: screen
      ? {
        allowPopIn: screen.allowPopIn === true,
        cameraEnabled: screen.cameraEnabled !== false,
        kid: screen.kid === true,
        showCallButton: screen.showCallButton !== false,
      }
      : null,
    canEditOthers: canEditOthers === true,
  };
}

function queryDeviceId(rawUrl) {
  const query = String(rawUrl || '').split('?')[1] || '';
  if (!query) return '';
  return new URLSearchParams(query).get('deviceId') || '';
}

function requestedOk(id) {
  return DEVICE_ID_RE.test(id);
}

function collectBody(req, maxSize) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxSize) {
        req.destroy?.();
        const error = new Error('Request body too large');
        error.code = 'too_large';
        reject(error);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

module.exports = {
  handleIntercomApi,
};
