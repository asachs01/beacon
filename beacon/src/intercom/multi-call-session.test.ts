import { describe, expect, it, vi } from 'vitest';
import {
  createMultiCallSession,
  joinRoomLabels,
  MAX_MESH_ROOMS,
  multiTileModifier,
} from './multi-call-session';
import type { IceCandidateSignal } from './messages';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const C = 'c'.repeat(32);
const D = 'd'.repeat(32);

function mediaStream(constraints: MediaStreamConstraints) {
  const kinds: Array<'audio' | 'video'> = [];
  if (constraints.audio) kinds.push('audio');
  if (constraints.video) kinds.push('video');
  const all = kinds.map((kind) => ({
    kind,
    enabled: true,
    readyState: 'live' as const,
    stop: vi.fn(),
  }));
  return {
    getTracks: () => all,
    getAudioTracks: () => all.filter((track) => track.kind === 'audio'),
    getVideoTracks: () => all.filter((track) => track.kind === 'video'),
  } as unknown as MediaStream;
}

function setup() {
  const sent = {
    invite: [] as Array<[string, string, boolean]>,
    hangup: [] as string[],
    offer: [] as string[],
  };
  let callSeq = 0;
  const peersCreated: Array<{ close: ReturnType<typeof vi.fn> }> = [];
  const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => mediaStream(constraints));
  const session = createMultiCallSession({
    transport: {
      invite: (callId, targetDeviceId, dropIn) => {
        sent.invite.push([callId, targetDeviceId, dropIn]);
        return true;
      },
      accept: () => true,
      decline: () => true,
      hangup: (callId) => {
        sent.hangup.push(callId);
        return true;
      },
      offer: (_callId, sdp) => {
        sent.offer.push(sdp);
        return true;
      },
      answer: () => true,
      ice: () => true,
    },
    getUserMedia,
    createPeer: () => {
      const peer = {
        addStream: vi.fn(),
        addTrack: vi.fn(),
        replaceTrack: vi.fn(async () => {}),
        createOffer: vi.fn(async () => 'offer-sdp'),
        createAnswer: vi.fn(async () => 'answer-sdp'),
        setRemoteDescription: vi.fn(async () => {}),
        addIceCandidate: vi.fn(async (_candidate: IceCandidateSignal) => {}),
        onIceCandidate() {},
        onRemoteStream() {},
        close: vi.fn(),
      };
      peersCreated.push(peer);
      return peer;
    },
    newCallId: () => `call-mesh${++callSeq}`,
  });
  session.noteHello({
    type: 'hello',
    deviceId: A,
    label: 'Kitchen',
    stunUrls: [],
    screen: { allowPopIn: true, cameraEnabled: true, kid: false },
  });
  return { session, sent, getUserMedia, peersCreated };
}

describe('multiTileModifier / joinRoomLabels', () => {
  it('clamps tile modifiers to 1–4', () => {
    expect(multiTileModifier(0)).toBe('intercom-stage--tiles-1');
    expect(multiTileModifier(2)).toBe('intercom-stage--tiles-2');
    expect(multiTileModifier(3)).toBe('intercom-stage--tiles-3');
    expect(multiTileModifier(9)).toBe(`intercom-stage--tiles-${MAX_MESH_ROOMS}`);
  });

  it('joins room labels for call headers', () => {
    expect(joinRoomLabels(['Den', 'Hall'])).toBe('Den, Hall');
    expect(joinRoomLabels(['Den', '', 'Hall'])).toBe('Den, Hall');
  });
});

describe('createMultiCallSession', () => {
  it('invites each selected room with its own call id', () => {
    const { session, sent } = setup();
    session.placeMany([
      { id: B, label: 'Den' },
      { id: C, label: 'Hall' },
    ], false);
    expect(sent.invite).toEqual([
      ['call-mesh1', B, false],
      ['call-mesh2', C, false],
    ]);
    const snap = session.snapshot();
    expect(snap.phase).toBe('active');
    expect(snap.legs).toHaveLength(2);
    expect(snap.legs.map((leg) => leg.peerLabel)).toEqual(['Den', 'Hall']);
  });

  it('caps the mesh at MAX_MESH_ROOMS and dedupes targets', () => {
    const { session, sent } = setup();
    const E = 'e'.repeat(32);
    session.placeMany([
      { id: B, label: 'Den' },
      { id: B, label: 'Den again' },
      { id: C, label: 'Hall' },
      { id: D, label: 'Office' },
      { id: E, label: 'Garage' },
      { id: 'f'.repeat(32), label: 'Extra' },
    ]);
    expect(sent.invite).toHaveLength(MAX_MESH_ROOMS);
    expect(sent.invite.map((row) => row[1])).toEqual([B, C, D, E]);
  });

  it('shares one getUserMedia stream across peers and keeps other legs when one hangs up', async () => {
    const { session, sent, getUserMedia } = setup();
    session.placeMany([
      { id: B, label: 'Den' },
      { id: C, label: 'Hall' },
    ]);
    const [den, hall] = session.snapshot().legs;
    session.onSignal({
      type: 'accept',
      callId: den.callId,
      fromDeviceId: B,
      dropIn: false,
    });
    session.onSignal({
      type: 'accept',
      callId: hall.callId,
      fromDeviceId: C,
      dropIn: false,
    });
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(sent.offer.length).toBe(2));

    session.hangupLeg(den.callId);
    expect(sent.hangup).toEqual([den.callId]);
    const after = session.snapshot();
    expect(after.phase).toBe('active');
    expect(after.legs.find((leg) => leg.callId === hall.callId)?.snapshot.state.phase).toMatch(
      /connecting|in-call|ringing/,
    );
    expect(after.legs.find((leg) => leg.callId === den.callId)?.snapshot.state.phase).toBe('ended');
  });

  it('hangupAll ends every open leg and releases shared media', async () => {
    const { session, sent, getUserMedia } = setup();
    session.placeMany([
      { id: B, label: 'Den' },
      { id: C, label: 'Hall' },
    ]);
    const legs = session.snapshot().legs;
    for (const leg of legs) {
      session.onSignal({
        type: 'accept',
        callId: leg.callId,
        fromDeviceId: leg.peerDeviceId,
        dropIn: false,
      });
    }
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    const stream = await getUserMedia.mock.results[0].value as MediaStream;
    session.hangupAll();
    expect(sent.hangup).toEqual(legs.map((leg) => leg.callId));
    expect(session.snapshot().phase).toBe('ended');
    expect(session.snapshot().localStream).toBeNull();
    expect(stream.getTracks().every((track) => (track.stop as ReturnType<typeof vi.fn>).mock.calls.length > 0)).toBe(true);
  });

  it('routes signaling only for owned call ids', () => {
    const { session } = setup();
    session.placeMany([{ id: B, label: 'Den' }, { id: C, label: 'Hall' }]);
    const [den] = session.snapshot().legs;
    expect(session.handles({
      type: 'decline',
      callId: den.callId,
      fromDeviceId: B,
    })).toBe(true);
    expect(session.handles({
      type: 'decline',
      callId: 'call-other1',
      fromDeviceId: B,
    })).toBe(false);
    expect(session.handles({
      type: 'hello',
      deviceId: A,
      label: 'Kitchen',
      stunUrls: [],
      screen: { allowPopIn: false, cameraEnabled: true, kid: false },
    })).toBe(false);
  });

  it('mutes the shared microphone for every peer', async () => {
    const { session, getUserMedia } = setup();
    session.placeMany([{ id: B, label: 'Den' }, { id: C, label: 'Hall' }]);
    for (const leg of session.snapshot().legs) {
      session.onSignal({
        type: 'accept',
        callId: leg.callId,
        fromDeviceId: leg.peerDeviceId,
        dropIn: false,
      });
    }
    await vi.waitFor(() => expect(session.snapshot().localStream).not.toBeNull());
    session.toggleMute();
    expect(session.snapshot().muted).toBe(true);
    expect(session.snapshot().localStream?.getAudioTracks().every((track) => track.enabled === false)).toBe(true);
  });
});
