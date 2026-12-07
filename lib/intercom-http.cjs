'use strict';

/**
 * Pop In allow-list and STUN config HTTP API.
 *
 * GET  /beacon-api/intercom/config
 * PUT  /beacon-api/intercom/pop-in   { allowFrom: string[], deviceId?: string }
 *
 * A paired device reads and writes only its own allow-list. Ingress (the
 * add-on panel) may read or write any paired device. Access tokens get the
 * STUN list and nothing about who may Pop In. The default list is empty.
 */

const { sanitizeStunUrls } = require('./intercom-ice.cjs');
const { DEVICE_ID_RE, MAX_ALLOW } = require('./intercom-policy.cjs');

const MAX_BODY_BYTES = 8 * 1024;

async function handleIntercomApi(req, res, ctx) {
  const pathname = ctx.pathname;
  if (pathname !== '/beacon-api/intercom/config' && pathname !== '/beacon-api/intercom/pop-in') {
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
    sendJson(res, 200, configBody(ctx, null, null));
    return;
  }
  if (actor.kind === 'device') {
    if (requested && requested !== actor.id) {
      sendJson(res, requestedOk(requested) ? 403 : 400, {
        error: requestedOk(requested) ? 'forbidden' : 'invalid_device',
      });
      return;
    }
    sendJson(res, 200, configBody(ctx, actor.id, ctx.policy.allowFrom(actor.id)));
    return;
  }
  if (!requested) {
    sendJson(res, 200, configBody(ctx, null, null));
    return;
  }
  if (!requestedOk(requested)) {
    sendJson(res, 400, { error: 'invalid_device' });
    return;
  }
  if (!ctx.deviceExists(requested)) {
    sendJson(res, 404, { error: 'device_not_found' });
    return;
  }
  sendJson(res, 200, configBody(ctx, requested, ctx.policy.allowFrom(requested)));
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
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !Array.isArray(payload.allowFrom)) {
    sendJson(res, 400, { error: 'invalid_message' });
    return;
  }
  if (payload.allowFrom.length > MAX_ALLOW) {
    sendJson(res, 400, { error: 'invalid_message' });
    return;
  }
  const requested = typeof payload.deviceId === 'string' ? payload.deviceId : '';
  let targetId = '';
  if (actor.kind === 'device') {
    targetId = requested || actor.id;
    if (targetId !== actor.id) {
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
  if (!requestedOk(targetId) || !ctx.deviceExists(targetId)) {
    sendJson(res, requestedOk(targetId) ? 404 : 400, {
      error: requestedOk(targetId) ? 'device_not_found' : 'invalid_device',
    });
    return;
  }
  for (const id of payload.allowFrom) {
    if (typeof id !== 'string' || !DEVICE_ID_RE.test(id) || id === targetId || !ctx.deviceExists(id)) {
      sendJson(res, 400, { error: 'invalid_device' });
      return;
    }
  }
  const saved = await ctx.policy.setAllowFrom(targetId, payload.allowFrom);
  if (!saved.ok) {
    sendJson(res, 400, { error: saved.error || 'invalid_message' });
    return;
  }
  sendJson(res, 200, { ok: true, deviceId: targetId, allowFrom: saved.allowFrom });
}

function classify(auth) {
  if (!auth || !auth.ok) return { kind: 'anonymous' };
  if (auth.via === 'ingress') return { kind: 'ingress' };
  if (!auth.session || auth.session.kind === 'token') return { kind: 'token' };
  if (typeof auth.session.id !== 'string' || !DEVICE_ID_RE.test(auth.session.id)) return { kind: 'anonymous' };
  return { kind: 'device', id: auth.session.id };
}

function configBody(ctx, deviceId, popInAllowFrom) {
  return {
    stunUrls: sanitizeStunUrls(ctx.stunUrls),
    deviceId,
    popInAllowFrom,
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
