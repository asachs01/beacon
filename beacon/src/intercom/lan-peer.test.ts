import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLanPeer } from './lan-peer';

describe('LAN peer connection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens a peer connection with host candidates and no TURN credentials', async () => {
    class FakeStream {
      private tracks: unknown[] = [];
      addTrack(track: unknown) { this.tracks.push(track); }
      getTracks() { return this.tracks; }
    }
    vi.stubGlobal('MediaStream', FakeStream);
    let config: RTCConfiguration | null = null;
    class FakePeer {
      onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null = null;
      ontrack: ((event: RTCTrackEvent) => void) | null = null;
      localDescription: RTCSessionDescription | null = null;
      constructor(next: RTCConfiguration) {
        config = next;
      }
      addTrack() {}
      close() {}
      async createOffer() {
        return { type: 'offer', sdp: 'v=0' };
      }
      async setLocalDescription(description: RTCSessionDescriptionInit) {
        this.localDescription = description as RTCSessionDescription;
      }
      async createAnswer() {
        return { type: 'answer', sdp: 'v=0' };
      }
      async setRemoteDescription() {}
      async addIceCandidate() {}
    }

    const peer = createLanPeer(
      ['stun:stun.example:3478', 'turn:evil.example:3478', 'turns:evil.example:5349'],
      FakePeer as unknown as typeof RTCPeerConnection,
    );
    expect(config).toEqual({
      iceServers: [{ urls: 'stun:stun.example:3478' }],
      iceTransportPolicy: 'all',
    });
    expect(JSON.stringify(config)).not.toMatch(/turn:|username|credential/i);

    const offer = await peer.createOffer();
    expect(offer).toBe('v=0');
    peer.close();
  });

  it('swaps the outgoing video track with replaceTrack', async () => {
    class FakeStream {
      private tracks: unknown[] = [];
      addTrack(track: unknown) { this.tracks.push(track); }
      getTracks() { return this.tracks; }
    }
    vi.stubGlobal('MediaStream', FakeStream);
    const replaced: unknown[] = [];
    const sender = {
      replaceTrack: async (track: unknown) => {
        replaced.push(track);
      },
    };
    class FakePeer {
      onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null = null;
      ontrack: ((event: RTCTrackEvent) => void) | null = null;
      addTrack() { return sender; }
      close() {}
      async createOffer() { return { type: 'offer', sdp: 'v=0' }; }
      async setLocalDescription() {}
      async createAnswer() { return { type: 'answer', sdp: 'v=0' }; }
      async setRemoteDescription() {}
      async addIceCandidate() {}
    }
    const peer = createLanPeer([], FakePeer as unknown as typeof RTCPeerConnection);
    const canvas = { kind: 'video' } as MediaStreamTrack;
    const camera = { kind: 'video' } as MediaStreamTrack;
    peer.addTrack(canvas, new FakeStream() as unknown as MediaStream);
    await peer.replaceTrack(camera);
    expect(replaced).toEqual([camera]);
    peer.close();
  });
});
