import { describe, expect, it } from 'vitest';
import {
  candidateDisposition,
  sanitizeStunUrls as sanitizeInServer,
  sdpDisposition,
  sdpHasActiveVideo,
  stunUrlsFromEnv,
} from '../../lib/intercom-ice.cjs';
import { callMediaConstraints, DEFAULT_STUN_URLS, outboundIceAllowed, peerConnectionConfig, sanitizeStunUrls } from './ice';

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

  it('keeps host candidates on the LAN and rejects TURN relay', () => {
    const relay = 'candidate:1 1 UDP 1 203.0.113.5 3478 typ relay';
    const srflx = 'candidate:1 1 UDP 1 203.0.113.5 3478 typ srflx';
    const host = 'candidate:1 1 UDP 1 192.168.1.20 54000 typ host';
    expect(candidateDisposition(relay, true)).toEqual({ ok: false, code: 'relay_forbidden' });
    expect(candidateDisposition(srflx, false)).toEqual({ ok: false, code: 'lan_only' });
    expect(candidateDisposition(srflx, true)).toEqual({ ok: true });
    expect(candidateDisposition(host, false)).toEqual({ ok: true });
    expect(candidateDisposition('', false)).toEqual({ ok: true });

    const sdp = `v=0\r\na=candidate:${relay.slice('candidate:'.length)}\r\n`;
    expect(sdpDisposition(sdp, true)).toEqual({ ok: false, code: 'relay_forbidden' });
    expect(sdpDisposition(`v=0\r\na=${host}\r\n`, false)).toEqual({ ok: true });
    expect(sdpHasActiveVideo('v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n')).toBe(true);
    expect(sdpHasActiveVideo('v=0\r\nm=video 0 UDP/TLS/RTP/SAVPF 96\r\n')).toBe(false);
    expect(sdpHasActiveVideo('v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n')).toBe(false);
  });

  it('treats only outbound video directions as an active camera', () => {
    const video = (direction?: string, port = 9) => {
      const lines = [
        'v=0',
        'o=- 1 1 IN IP4 127.0.0.1',
        's=-',
        't=0 0',
        `m=video ${port} UDP/TLS/RTP/SAVPF 96`,
        'c=IN IP4 0.0.0.0',
        'a=rtpmap:96 VP8/90000',
      ];
      if (direction) lines.push(`a=${direction}`);
      return lines.join('\r\n');
    };
    const mixed = (videoDirection: string) => [
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=sendrecv',
      'a=rtpmap:111 opus/48000/2',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=rtpmap:96 VP8/90000',
      `a=${videoDirection}`,
    ].join('\r\n');

    expect(sdpHasActiveVideo(video('recvonly'))).toBe(false);
    expect(sdpHasActiveVideo(video('inactive'))).toBe(false);
    expect(sdpHasActiveVideo(video('sendrecv'))).toBe(true);
    expect(sdpHasActiveVideo(video('sendonly'))).toBe(true);
    expect(sdpHasActiveVideo(video())).toBe(true);
    expect(sdpHasActiveVideo(video('sendrecv', 0))).toBe(false);
    expect(sdpHasActiveVideo(video('recvonly', 0))).toBe(false);
    expect(sdpHasActiveVideo(video('SENDONLY'))).toBe(true);
    expect(sdpHasActiveVideo(mixed('recvonly'))).toBe(false);
    expect(sdpHasActiveVideo(mixed('inactive'))).toBe(false);
    expect(sdpHasActiveVideo(mixed('sendrecv'))).toBe(true);
    expect(sdpHasActiveVideo(mixed('sendonly'))).toBe(true);
    expect(sdpHasActiveVideo([
      'v=0',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=recvonly',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=sendrecv',
    ].join('\r\n'))).toBe(false);
    expect(sdpHasActiveVideo([
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=recvonly',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=sendonly',
    ].join('\r\n'))).toBe(true);
    expect(sdpHasActiveVideo([
      'v=0',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=recvonly',
      'm=video 9 UDP/TLS/RTP/SAVPF 97',
      'a=sendrecv',
    ].join('\r\n'))).toBe(true);
    expect(sdpHasActiveVideo([
      'v=0',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=sendrecv',
      'a=recvonly',
    ].join('\r\n'))).toBe(false);
  });

  it('asks for audio only when the camera switch is off and never sends a relay candidate', () => {
    expect(callMediaConstraints(false)).toEqual({ audio: true, video: false });
    expect(callMediaConstraints(true).video).toEqual({ facingMode: 'user' });
    expect(outboundIceAllowed('candidate:1 1 UDP 1 203.0.113.5 9 typ relay', true)).toBe(false);
    expect(outboundIceAllowed('candidate:1 1 UDP 1 203.0.113.5 9 typ srflx', false)).toBe(false);
    expect(outboundIceAllowed('candidate:1 1 UDP 1 203.0.113.5 9 typ srflx', true)).toBe(true);
    expect(outboundIceAllowed('candidate:1 1 UDP 1 192.168.1.9 54000 typ host', false)).toBe(true);
    expect(outboundIceAllowed(null, false)).toBe(true);
  });
});
