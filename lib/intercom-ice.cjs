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

/**
 * True when the SDP sends video.
 *
 * A non-zero `m=video` port is outbound video only when that media section's
 * direction is `a=sendrecv`, `a=sendonly`, or omitted (the default is
 * sendrecv). `a=recvonly` and `a=inactive` are not sending video: a
 * camera-off screen answers a camera-on caller with a non-zero `m=video`
 * line and `a=recvonly`, and that answer must not be treated as camera_off.
 * Port 0 rejects the section. Direction is read per media section, and the
 * last direction attribute in the section wins.
 */
function sdpHasActiveVideo(sdp) {
  const lines = String(sdp).split(/\r?\n/);
  let inVideo = false;
  let port = 0;
  let direction = '';
  const outbound = () => {
    if (!inVideo || port === 0) return false;
    return direction === '' || direction === 'sendrecv' || direction === 'sendonly';
  };
  for (const line of lines) {
    if (/^m=/i.test(line)) {
      if (outbound()) return true;
      const match = /^m=video[ \t]+(\d+)/i.exec(line);
      inVideo = match != null;
      port = match ? Number(match[1]) : 0;
      direction = '';
      continue;
    }
    if (!inVideo) continue;
    const dir = /^a=(sendrecv|sendonly|recvonly|inactive)\s*$/i.exec(line);
    if (dir) direction = dir[1].toLowerCase();
  }
  return outbound();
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
