'use strict';

/**
 * Who may call Beacon.
 *
 * Ingress trust is the socket peer, and only in add-on mode. The Supervisor
 * ingress proxy connects from 172.30.32.2. Headers such as X-Ingress-Path,
 * X-Forwarded-For, and X-Hass-Source are never consulted.
 *
 * Standalone mode never trusts that address, even if a client somehow
 * presents it.
 *
 * 172.30.32.1 is not trusted. Supervisor's hassio network uses
 * 172.30.32.0/23, and that address is the bridge gateway
 * (supervisor/docker/network.py: gateway = DOCKER_IPV4_NETWORK_MASK[1]).
 * Home Assistant Core runs with network_mode="host" and only *reports*
 * the gateway as its IP (supervisor/docker/homeassistant.py: ip_address).
 * Add-ons are allocated from 172.30.33.0/24 (DOCKER_IPV4_NETWORK_RANGE).
 * Plugins are pinned to .3–.6 (dns, audio, cli, observer). A host-networked
 * add-on shares the gateway, so 172.30.32.1 is not Core alone.
 * https://github.com/home-assistant/supervisor/blob/main/supervisor/docker/network.py
 * https://github.com/home-assistant/supervisor/blob/main/supervisor/docker/homeassistant.py
 * https://github.com/home-assistant/supervisor/blob/main/supervisor/const.py
 */

const { COOKIE_NAME } = require('./device-sessions.cjs');

const INGRESS_IP = '172.30.32.2';

/**
 * Exact paths that never need a paired session. Everything else is
 * protected unless it is a static file the pairing screen has to load.
 */
const PUBLIC_PATHS = new Set([
  '/health',
  '/beacon-api/native-bridge',
  '/beacon-auth/pair',
  '/beacon-auth/session',
  '/',
  '/index.html',
  '/runtime-config.js',
  '/manifest.json',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/favicon.svg',
  '/favicon.png',
  '/apple-touch-icon.png',
  '/apple-touch-icon-precomposed.png',
  '/sw.js',
  '/service-worker.js',
]);

/** Built SPA files (JS, CSS, fonts, icons) served before a session exists. */
const PUBLIC_PREFIXES = [
  '/assets/',
  '/fonts/',
  '/icons/',
  '/src/assets/',
];

function normalizeIp(address) {
  const raw = String(address || '');
  if (raw.startsWith('::ffff:')) return raw.slice('::ffff:'.length);
  return raw;
}

function clientIp(req) {
  return normalizeIp(req.socket && req.socket.remoteAddress) || 'unknown';
}

/**
 * @param {{ mode: 'addon' | 'standalone', remoteAddress?: string }} input
 */
function isTrustedIngress(input) {
  if (!input || input.mode !== 'addon') return false;
  return normalizeIp(input.remoteAddress) === INGRESS_IP;
}

function decodePathname(pathname) {
  const raw = pathname || '/';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Deny by default. Only the explicit public allowlist is reachable without
 * a paired session or access token. A `..` segment is never public, so a
 * prefix such as /assets/ cannot be used to climb out of the static tree.
 */
function classifyPath(pathname) {
  const pathOnly = decodePathname(pathname);
  if (pathOnly.includes('\0')) return 'protected';
  if (pathOnly.split('/').includes('..')) return 'protected';
  if (PUBLIC_PATHS.has(pathOnly)) return 'public';
  for (const prefix of PUBLIC_PREFIXES) {
    if (pathOnly.startsWith(prefix)) return 'public';
  }
  return 'protected';
}

/**
 * A protected path still skips the session check when the socket peer is
 * trusted ingress. Headers are not an input here.
 */
function credentialRequired(pathname, trustedIngress) {
  return classifyPath(pathname) === 'protected' && !trustedIngress;
}

function readCookie(req, name) {
  const header = req.headers?.cookie || '';
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) === name) {
      try {
        return decodeURIComponent(trimmed.slice(eq + 1));
      } catch {
        return '';
      }
    }
  }
  return '';
}

function readBearer(req) {
  const header = String(req.headers?.authorization || '');
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1] : '';
}

function readQuerySession(req) {
  const raw = req.url || '';
  const query = raw.split('?')[1] || '';
  if (!query) return '';
  return new URLSearchParams(query).get('session') || '';
}

/**
 * Cookie, then Authorization bearer, then `session` query (native webviews
 * and websocket upgrades, which cannot always send a header).
 */
function readPresentedToken(req) {
  return readCookie(req, COOKIE_NAME) || readBearer(req) || readQuerySession(req);
}

/** Drop the Beacon session query before a URL is forwarded to Home Assistant. */
function stripSessionQuery(url) {
  const raw = String(url || '');
  const q = raw.indexOf('?');
  if (q === -1) return raw;
  const params = new URLSearchParams(raw.slice(q + 1));
  if (!params.has('session')) return raw;
  params.delete('session');
  const rest = params.toString();
  return rest ? `${raw.slice(0, q)}?${rest}` : raw.slice(0, q);
}

/**
 * Copy headers for an upstream Home Assistant request without the Beacon
 * session cookie or a bearer token that is the Beacon session.
 */
function headersForUpstream(req) {
  const headers = { ...(req.headers || {}) };
  const presented = readPresentedToken(req);
  const authorization = String(headers.authorization || '');
  if (presented && authorization === `Bearer ${presented}`) delete headers.authorization;
  if (headers.cookie) {
    const kept = String(headers.cookie)
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part && !part.startsWith(`${COOKIE_NAME}=`));
    if (kept.length) headers.cookie = kept.join('; ');
    else delete headers.cookie;
  }
  return headers;
}

function createSocketRegistry() {
  const bySession = new Map();

  function track(sessionId, socket) {
    if (!sessionId || !socket) return;
    let set = bySession.get(sessionId);
    if (!set) {
      set = new Set();
      bySession.set(sessionId, set);
    }
    set.add(socket);
    const drop = () => {
      set.delete(socket);
      if (set.size === 0) bySession.delete(sessionId);
    };
    socket.on?.('close', drop);
  }

  function closeSession(sessionId) {
    const set = bySession.get(sessionId);
    if (!set) return;
    const sockets = [...set];
    bySession.delete(sessionId);
    for (const socket of sockets) {
      try {
        if (typeof socket.terminate === 'function') socket.terminate();
        else if (typeof socket.destroy === 'function') socket.destroy();
        else socket.close?.();
      } catch { /* already closed */ }
    }
  }

  return { track, closeSession };
}

function retryAfterSeconds(retryAfterMs) {
  return Math.max(1, Math.ceil(retryAfterMs / 1000));
}

module.exports = {
  INGRESS_IP,
  PUBLIC_PATHS,
  PUBLIC_PREFIXES,
  classifyPath,
  credentialRequired,
  clientIp,
  createSocketRegistry,
  isTrustedIngress,
  normalizeIp,
  readBearer,
  readCookie,
  headersForUpstream,
  readPresentedToken,
  readQuerySession,
  stripSessionQuery,
  retryAfterSeconds,
};
