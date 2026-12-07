import { describe, expect, it } from 'vitest';
import { sanitizeStunUrls as sanitizeInServer, stunUrlsFromEnv } from '../../lib/intercom-ice.cjs';
import { DEFAULT_STUN_URLS, peerConnectionConfig, sanitizeStunUrls } from './ice';

const SAMPLES = [
  'stun:stun.example:19302',
  ' stun:stun.l.example:3478 ',
  'stun:stun.example:19302',
  'turn:turn.example:3478',
  'turns:turn.example:5349?transport=tcp',
  'stun:user:secret@stun.example:19302',
  'stuns:stun.example:5349',
  'https://stun.example/stun',
  'stun:stun.example:0',
  'stun:stun.example:65536',
  'stun:[2001:db8::1]:3478',
  '',
  null,
  { urls: 'stun:stun.example:19302', username: 'user', credential: 'secret' },
];

describe('intercom ICE config', () => {
  it('keeps STUN URLs only and stays aligned with the server sanitizer', () => {
    expect(sanitizeStunUrls(SAMPLES)).toEqual(sanitizeInServer(SAMPLES));
    expect(sanitizeStunUrls(SAMPLES)).toEqual([
      'stun:stun.example:19302',
      'stun:stun.l.example:3478',
      'stun:[2001:db8::1]:3478',
    ]);
    expect(stunUrlsFromEnv('turn:evil.example:3478, stun:stun.example:19302')).toEqual([
      'stun:stun.example:19302',
    ]);
    expect(stunUrlsFromEnv('')).toEqual([]);
    expect(stunUrlsFromEnv(undefined)).toEqual([]);
  });

  it('builds a peer config with no TURN server and no credentials', () => {
    expect(DEFAULT_STUN_URLS).toEqual([]);
    const empty = peerConnectionConfig();
    expect(empty).toEqual({ iceServers: [], iceTransportPolicy: 'all' });
    const config = peerConnectionConfig(SAMPLES);
    expect(config.iceTransportPolicy).toBe('all');
    expect(config.iceServers).toEqual([
      { urls: 'stun:stun.example:19302' },
      { urls: 'stun:stun.l.example:3478' },
      { urls: 'stun:[2001:db8::1]:3478' },
    ]);
    for (const server of config.iceServers) {
      expect(Object.keys(server)).toEqual(['urls']);
    }
    const encoded = JSON.stringify(config);
    expect(encoded).not.toContain('turn:');
    expect(encoded).not.toContain('credential');
    expect(encoded).not.toContain('username');
  });
});
