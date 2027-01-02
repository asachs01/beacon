'use strict';

/**
 * Photo browsing for Beacon's slideshow and the Settings → Photos folder
 * picker (#174).
 *
 * Home Assistant serves media_source browse and resolve only over its
 * WebSocket API (`media_source/browse_media`, `media_source/resolve_media`;
 * homeassistant/components/media_source/http.py). There is no REST route for
 * either, so the old GET /api/media_source/browse_media request was a 404 on
 * every install. resolve_media returns a signed relative URL such as
 * `/media/local/Pictures/a.jpg?authSig=...` that HA serves for 24 hours.
 *
 * Pure apart from the injected WebSocket constructor.
 */

const { haNotConfiguredError } = require('./ha-connection.cjs');

const MAX_ID_LENGTH = 2048;
const MAX_PHOTOS = 1000;
const RESOLVE_CONCURRENCY = 8;
const MEDIA_ROUTE = '/beacon-api/ha-media';

function isMediaSourceId(value) {
  if (value === '') return true;
  return typeof value === 'string'
    && value.length <= MAX_ID_LENGTH
    && value.startsWith('media-source://')
    && !value.includes('\0');
}

/**
 * Immich (and some other HA media sources) mark expandable directories with
 * media_content_type "image" while setting can_expand: true. Those nodes are
 * folders, not photos (#355). Prefer can_expand; only treat as an image when
 * the node is not expandable.
 */
function isImageChild(child) {
  if (!child || typeof child !== 'object') return false;
  if (child.can_expand === true) return false;
  const type = String(child.media_content_type || '');
  if (type.startsWith('image')) return true;
  return child.media_class === 'image' && child.can_play === true;
}

function isFolderChild(child) {
  if (!child || typeof child !== 'object') return false;
  if (child.can_expand === true) return true;
  const type = String(child.media_content_type || '');
  return !type.startsWith('image') && !type.startsWith('video') && !type.startsWith('audio');
}

/**
 * The URL the browser loads. Through ingress the page is on Home Assistant's
 * own origin, so the signed root-relative URL works as-is. A browser that
 * opened Beacon on its own port cannot reach HA's /media/ path, so those
 * requests go through Beacon's /beacon-api/ha-media route.
 */
function toClientPhoto(url, title, viaHomeAssistant) {
  if (typeof url !== 'string' || !url) return null;
  if (/^https?:\/\//i.test(url)) return { url, caption: title, via: 'absolute' };
  if (!url.startsWith('/')) return null;
  if (viaHomeAssistant) return { url, caption: title, via: 'home-assistant' };
  if (!url.startsWith('/media/')) return null;
  return { url: `${MEDIA_ROUTE}${url}`, caption: title, via: 'beacon' };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await fn(items[index]);
    }
  }
  const workers = [];
  for (let i = 0; i < Math.min(limit, items.length); i += 1) workers.push(worker());
  await Promise.all(workers);
  return out;
}

/**
 * Browse one media folder. With resolve, also returns playable photo URLs
 * for the images directly in it (not nested folders).
 * @param {(command: object) => Promise<any>} send one HA WebSocket command
 */
async function listMediaFolder(send, mediaContentId, options = {}) {
  const resolve = options.resolve === true;
  const viaHomeAssistant = options.viaHomeAssistant === true;
  const browsed = await send({ type: 'media_source/browse_media', media_content_id: mediaContentId || '' });
  const children = Array.isArray(browsed && browsed.children) ? browsed.children : [];
  const folders = children
    .filter(isFolderChild)
    .map((child) => ({
      media_content_id: String(child.media_content_id || ''),
      title: String(child.title || child.media_content_id || ''),
      media_content_type: String(child.media_content_type || ''),
      can_expand: child.can_expand === true,
    }))
    .filter((child) => child.media_content_id);

  if (!resolve) return { children: folders, photos: [] };

  const images = children.filter(isImageChild).slice(0, MAX_PHOTOS);
  const resolved = await mapLimit(images, RESOLVE_CONCURRENCY, async (child) => {
    try {
      const result = await send({ type: 'media_source/resolve_media', media_content_id: child.media_content_id });
      const mime = result && typeof result.mime_type === 'string' ? result.mime_type : '';
      if (mime && !mime.startsWith('image/')) return null;
      return toClientPhoto(result && result.url, String(child.title || ''), viaHomeAssistant);
    } catch {
      return null;
    }
  });
  return { children: folders, photos: resolved.filter(Boolean) };
}

/**
 * /beacon-api/ha-media/media/<dir>/<path>?authSig=... → /media/<dir>/<path>?authSig=...
 * Only HA's signed /media/ view is reachable; anything else is null.
 */
function haMediaUpstreamPath(rawUrl) {
  const value = String(rawUrl || '');
  if (!value.startsWith(`${MEDIA_ROUTE}/media/`)) return null;
  const rest = value.slice(MEDIA_ROUTE.length);
  const queryAt = rest.indexOf('?');
  const pathPart = queryAt === -1 ? rest : rest.slice(0, queryAt);
  const query = queryAt === -1 ? '' : rest.slice(queryAt + 1);
  let decoded;
  try {
    decoded = decodeURIComponent(pathPart);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  if (decoded.split('/').some((segment) => segment === '..' || segment === '.')) return null;
  const params = new URLSearchParams(query);
  const sig = params.get('authSig');
  if (!sig || [...params.keys()].some((key) => key !== 'authSig' && key !== 'session')) return null;
  return `${pathPart}?authSig=${encodeURIComponent(sig)}`;
}

/**
 * One authenticated HA WebSocket for a batch of commands (browse plus one
 * resolve per photo), instead of a new connection per command.
 */
function openHaWsSession({ url, token, WebSocketImpl, timeoutMs = 20000 }) {
  return new Promise((resolveSession, rejectSession) => {
    if (!url) { rejectSession(haNotConfiguredError()); return; }
    if (!token) { rejectSession(new Error('No Home Assistant token available')); return; }
    const ws = new WebSocketImpl(url);
    const pending = new Map();
    let nextId = 1;
    let ready = false;
    let closed = false;

    function failAll(err) {
      for (const { reject } of pending.values()) reject(err);
      pending.clear();
    }
    const timer = setTimeout(() => {
      const err = new Error('Home Assistant WebSocket command timed out');
      if (!ready) rejectSession(err);
      failAll(err);
      close();
    }, timeoutMs);

    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* ignore */ }
    }

    function send(command) {
      if (closed) return Promise.reject(new Error('Home Assistant WebSocket closed'));
      const id = nextId;
      nextId += 1;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ ...command, id }));
      });
    }

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString('utf8')); } catch { return; }
      if (msg.type === 'auth_required') {
        ws.send(JSON.stringify({ type: 'auth', access_token: token }));
        return;
      }
      if (msg.type === 'auth_invalid') {
        rejectSession(new Error('Home Assistant WebSocket auth failed'));
        close();
        return;
      }
      if (msg.type === 'auth_ok') {
        ready = true;
        resolveSession({ send, close });
        return;
      }
      if (msg.type === 'result' && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.success) resolve(msg.result);
        else {
          reject(Object.assign(new Error((msg.error && msg.error.message) || 'Home Assistant command failed'), {
            code: msg.error && msg.error.code,
          }));
        }
      }
    });
    ws.on('error', (err) => {
      if (!ready) rejectSession(err);
      failAll(err);
      close();
    });
    ws.on('close', () => {
      const err = new Error('Home Assistant WebSocket closed unexpectedly');
      if (!ready) rejectSession(err);
      failAll(err);
      closed = true;
      clearTimeout(timer);
    });
  });
}

module.exports = {
  MEDIA_ROUTE,
  MAX_PHOTOS,
  haMediaUpstreamPath,
  isMediaSourceId,
  listMediaFolder,
  openHaWsSession,
  toClientPhoto,
};
