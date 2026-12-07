'use strict';

/**
 * STUN URLs for Pop In and Call.
 *
 * The default is an empty list: peer connections gather host candidates
 * only, and the two screens have to reach each other on the LAN. Beacon
 * does not use TURN. A `turn:` or `turns:` URL is dropped, and usernames
 * or credentials are never accepted, so none can be hardcoded or relayed.
 * Keep this in sync with src/intercom/ice.ts.
 */

const MAX_STUN_SERVERS = 4;
const MAX_STUN_URL_LENGTH = 200;
const STUN_URL = /^stun:([A-Za-z0-9._~-]+|\[[0-9A-Fa-f:]+\])(?::([0-9]{1,5}))?$/;

function sanitizeStunUrl(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text.length > MAX_STUN_URL_LENGTH) return null;
  if (text.includes('@') || text.includes('/') || text.includes('?') || text.includes('#') || text.includes('\\')) {
    return null;
  }
  const match = STUN_URL.exec(text);
  if (!match) return null;
  if (match[2] != null) {
    const port = Number(match[2]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  }
  return text;
}

function sanitizeStunUrls(input) {
  const values = Array.isArray(input) ? input : [];
  const urls = [];
  for (const value of values) {
    const url = sanitizeStunUrl(value);
    if (!url || urls.includes(url)) continue;
    urls.push(url);
    if (urls.length >= MAX_STUN_SERVERS) break;
  }
  return urls;
}

/** Comma-separated env / add-on option. Empty means LAN host candidates only. */
function stunUrlsFromEnv(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  return sanitizeStunUrls(raw.split(','));
}

/**
 * Relay candidates are TURN. Reflexive candidates (srflx, prflx) come from
 * STUN. With no STUN configured, only host candidates stay on the LAN.
 * An empty candidate is the end-of-candidates marker and is allowed.
 */
function candidateDisposition(candidate, allowReflexive) {
  if (candidate == null || candidate === '') return { ok: true };
  if (typeof candidate !== 'string') return { ok: false, code: 'invalid_message' };
  if (/\btyp relay\b/i.test(candidate)) return { ok: false, code: 'relay_forbidden' };
  const reflexive = /\btyp (?:srflx|prflx)\b/i.test(candidate);
  const host = /\btyp host\b/i.test(candidate);
  if (!host && (reflexive || /\btyp\b/i.test(candidate))) {
    if (!allowReflexive || !reflexive) return { ok: false, code: 'lan_only' };
  }
  return { ok: true };
}

function sdpDisposition(sdp, allowReflexive) {
  const lines = String(sdp).split(/\r?\n/);
  for (const line of lines) {
    if (!/^a=candidate:/i.test(line)) continue;
    const result = candidateDisposition(line, allowReflexive);
    if (!result.ok) return result;
  }
  return { ok: true };
}

/** True when the SDP asks for a video stream. Port 0 means video is disabled. */
function sdpHasActiveVideo(sdp) {
  return /^m=video[ \t]+(?!0(?:[ \t]|$))\d+/im.test(sdp);
}

module.exports = {
  MAX_STUN_SERVERS,
  MAX_STUN_URL_LENGTH,
  candidateDisposition,
  sanitizeStunUrl,
  sanitizeStunUrls,
  sdpDisposition,
  sdpHasActiveVideo,
  stunUrlsFromEnv,
};
