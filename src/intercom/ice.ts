/**
 * ICE configuration for Pop In and Call.
 *
 * The default is no STUN server. Browsers then gather host candidates only,
 * so two Beacon screens have to reach each other on the LAN. mDNS host
 * candidates (.local) often do not connect across devices; an admin can set
 * STUN URLs when that happens. STUN is optional and off by default because a
 * public STUN server learns the devices' public addresses.
 *
 * TURN is not supported. URLs that are not `stun:` are dropped, including
 * `turn:` and `turns:`, and this module never sets a username or credential.
 * Keep the sanitizer in sync with lib/intercom-ice.cjs.
 */

export const DEFAULT_STUN_URLS: readonly string[] = [];

const MAX_STUN_SERVERS = 4;
const MAX_STUN_URL_LENGTH = 200;
const STUN_URL = /^stun:([A-Za-z0-9._~-]+|\[[0-9A-Fa-f:]+\])(?::([0-9]{1,5}))?$/;

export interface IntercomIceServer {
  urls: string;
}

export interface IntercomPeerConfig {
  iceServers: IntercomIceServer[];
  /**
   * Always `all`, so host candidates are gathered. Never `relay`: Beacon
   * has no TURN server and does not relay audio or video.
   */
  iceTransportPolicy: 'all';
}

export function sanitizeStunUrl(value: unknown): string | null {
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

export function sanitizeStunUrls(input: unknown): string[] {
  const values = Array.isArray(input) ? input : [];
  const urls: string[] = [];
  for (const value of values) {
    const url = sanitizeStunUrl(value);
    if (!url || urls.includes(url)) continue;
    urls.push(url);
    if (urls.length >= MAX_STUN_SERVERS) break;
  }
  return urls;
}

/**
 * Whether this device may send the candidate to the peer.
 * Relay (TURN) is never sent. Reflexive candidates are sent only when the
 * add-on actually configured a STUN server. The default is host only.
 */
export function outboundIceAllowed(candidate: string | null, allowReflexive: boolean): boolean {
  if (candidate == null || candidate === '') return true;
  if (/\btyp relay\b/i.test(candidate)) return false;
  const reflexive = /\btyp (?:srflx|prflx)\b/i.test(candidate);
  const host = /\btyp host\b/i.test(candidate);
  if (!host && (reflexive || /\btyp\b/i.test(candidate))) return allowReflexive && reflexive;
  return true;
}

/** Audio always. Video only when this screen's camera switch is on. */
export function callMediaConstraints(cameraEnabled: boolean): MediaStreamConstraints {
  return {
    audio: true,
    video: cameraEnabled ? { facingMode: 'user' } : false,
  };
}

/** Config for an RTCPeerConnection. Does not open a peer connection. */
export function peerConnectionConfig(stunUrls: readonly unknown[] = DEFAULT_STUN_URLS): IntercomPeerConfig {
  return {
    iceServers: sanitizeStunUrls(stunUrls).map((url) => ({ urls: url })),
    iceTransportPolicy: 'all',
  };
}
