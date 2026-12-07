import { describe, expect, it, vi } from 'vitest';
import { createCallController, type CallPeer } from './call-controller';
import type { IceCandidateSignal } from './messages';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const CALL = 'call-ring1';

function mediaStream(constraints: MediaStreamConstraints) {
  const kinds: Array<'audio' | 'video'> = [];
  if (constraints.audio) kinds.push('audio');
  if (constraints.video) kinds.push('video');
  const all = kinds.map((kind) => ({ kind, enabled: true, stop: vi.fn() }));
  return {
    getTracks: () => all,
    getAudioTracks: () => all.filter((track) => track.kind === 'audio'),
    getVideoTracks: () => all.filter((track) => track.kind === 'video'),
  } as unknown as MediaStream;
}

function setup(cameraEnabled = false, stunUrls: string[] = []) {
  const sent = {
    invite: [] as Array<[string, string]>,
    accept: [] as string[],
    decline: [] as string[],
    hangup: [] as string[],
    offer: [] as string[],
    answer: [] as string[],
    ice: [] as IceCandidateSignal[],
  };
  const added: IceCandidateSignal[] = [];
  let emitIce: (candidate: IceCandidateSignal) => void = () => {};
  const peer: CallPeer = {
    addStream: vi.fn(),
    createOffer: vi.fn(async () => 'offer-sdp'),
    createAnswer: vi.fn(async () => 'answer-sdp'),
    setRemoteDescription: vi.fn(async () => {}),
    addIceCandidate: vi.fn(async (candidate: IceCandidateSignal) => {
      added.push(candidate);
    }),
    onIceCandidate(handler) {
      emitIce = handler;
    },
    onRemoteStream: vi.fn(),
    close: vi.fn(),
  };
  const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => mediaStream(constraints));
  const createPeer = vi.fn(() => peer);
  const controller = createCallController({
    transport: {
      invite: (callId, targetDeviceId) => {
        sent.invite.push([callId, targetDeviceId]);
        return true;
      },
      accept: (callId) => {
        sent.accept.push(callId);
        return true;
      },
      decline: (callId) => {
        sent.decline.push(callId);
        return true;
      },
      hangup: (callId) => {
        sent.hangup.push(callId);
        return true;
      },
      offer: (_callId, sdp) => {
        sent.offer.push(sdp);
        return true;
      },
      answer: (_callId, sdp) => {
        sent.answer.push(sdp);
        return true;
      },
      ice: (_callId, candidate) => {
        sent.ice.push(candidate);
        return true;
      },
    },
    getUserMedia,
    createPeer,
    newCallId: () => CALL,
  });
  controller.onSignal({
    type: 'hello',
    deviceId: A,
    label: 'Kitchen',
    stunUrls,
    screen: { allowPopIn: false, cameraEnabled, kid: false },
  });
  return {
    controller,
    sent,
    getUserMedia,
    createPeer,
    added,
    emitIce: (candidate: IceCandidateSignal) => emitIce(candidate),
  };
}

const relay: IceCandidateSignal = {
  candidate: 'candidate:1 1 UDP 1 203.0.113.5 9 typ relay',
  sdpMid: '0',
  sdpMLineIndex: 0,
};
const host: IceCandidateSignal = {
  candidate: 'candidate:1 1 UDP 1 192.168.1.9 54000 typ host',
  sdpMid: '0',
  sdpMLineIndex: 0,
};

describe('LAN call controller', () => {
  it('keeps the camera closed until the other screen answers, then asks for audio only', async () => {
    const { controller, sent, getUserMedia, createPeer } = setup(false);
    controller.place(B, 'Den');
    expect(sent.invite).toEqual([[CALL, B]]);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(createPeer).not.toHaveBeenCalled();

    controller.onSignal({ type: 'accept', callId: CALL, fromDeviceId: B, dropIn: false });
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false }));
    expect(createPeer).toHaveBeenCalledWith([]);
    await vi.waitFor(() => expect(sent.offer).toEqual(['offer-sdp']));
  });

  it('requests video only when this screen’s camera switch is on', async () => {
    const { controller, getUserMedia } = setup(true);
    controller.place(B, 'Den');
    controller.onSignal({ type: 'accept', callId: CALL, fromDeviceId: B, dropIn: false });
    await vi.waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: { facingMode: 'user' } });
    });
  });

  it('hangs up a ringing call without opening the camera', () => {
    const { controller, sent, getUserMedia } = setup(false);
    controller.place(B, 'Den');
    controller.hangup();
    expect(sent.hangup).toEqual([CALL]);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(controller.snapshot().state.phase).toBe('ended');
  });

  it('shows Answer for a Pop In and does not open the camera until Answer', async () => {
    const { controller, sent, getUserMedia } = setup(false);
    controller.onSignal({
      type: 'invite',
      callId: 'call-popin1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: true,
    });
    expect(controller.snapshot().state.phase).toBe('ringing');
    expect(controller.snapshot().state.role).toBe('callee');
    expect(getUserMedia).not.toHaveBeenCalled();

    controller.onSignal({
      type: 'offer',
      callId: 'call-popin1',
      fromDeviceId: B,
      sdp: 'v=0',
    });
    expect(getUserMedia).not.toHaveBeenCalled();

    controller.answer();
    expect(sent.accept).toEqual([]);
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false }));
    await vi.waitFor(() => expect(sent.answer).toEqual(['answer-sdp']));
  });

  it('declines a normal ring and hangs up a Pop In the add-on already accepted', () => {
    const normal = setup(false);
    normal.controller.onSignal({
      type: 'invite',
      callId: 'call-answer1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: false,
    });
    normal.controller.decline();
    expect(normal.sent.decline).toEqual(['call-answer1']);
    expect(normal.sent.hangup).toEqual([]);
    expect(normal.getUserMedia).not.toHaveBeenCalled();

    const popIn = setup(false);
    popIn.controller.onSignal({
      type: 'invite',
      callId: 'call-popin1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: true,
    });
    popIn.controller.decline();
    expect(popIn.sent.hangup).toEqual(['call-popin1']);
    expect(popIn.sent.decline).toEqual([]);
    expect(popIn.sent.accept).toEqual([]);
    expect(popIn.getUserMedia).not.toHaveBeenCalled();
  });

  it('drops relay candidates and keeps host candidates on the LAN', async () => {
    const { controller, sent, added, emitIce, createPeer } = setup(false);
    controller.onSignal({
      type: 'invite',
      callId: 'call-answer1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: false,
    });
    controller.answer();
    await vi.waitFor(() => expect(createPeer).toHaveBeenCalled());
    emitIce(relay);
    emitIce(host);
    expect(sent.ice).toEqual([host]);

    controller.onSignal({
      type: 'offer',
      callId: 'call-answer1',
      fromDeviceId: B,
      sdp: 'v=0',
    });
    await vi.waitFor(() => expect(sent.answer).toEqual(['answer-sdp']));
    controller.onSignal({ type: 'ice', callId: 'call-answer1', fromDeviceId: B, candidate: relay });
    controller.onSignal({ type: 'ice', callId: 'call-answer1', fromDeviceId: B, candidate: host });
    await vi.waitFor(() => expect(added).toEqual([host]));
  });

  it('sends a reflexive candidate only when the add-on configured STUN', async () => {
    const srflx: IceCandidateSignal = {
      candidate: 'candidate:1 1 UDP 1 203.0.113.8 20000 typ srflx',
      sdpMid: '0',
      sdpMLineIndex: 0,
    };
    const closed = setup(false);
    closed.controller.onSignal({
      type: 'invite',
      callId: 'call-answer1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: false,
    });
    closed.controller.answer();
    await vi.waitFor(() => expect(closed.createPeer).toHaveBeenCalled());
    closed.emitIce(srflx);
    expect(closed.sent.ice).toEqual([]);

    const open = setup(false, ['stun:stun.l.google.com:19302']);
    open.controller.onSignal({
      type: 'invite',
      callId: 'call-answer1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: false,
    });
    open.controller.answer();
    await vi.waitFor(() => expect(open.createPeer).toHaveBeenCalledWith(['stun:stun.l.google.com:19302']));
    open.emitIce(srflx);
    open.emitIce(relay);
    expect(open.sent.ice).toEqual([srflx]);
  });

  it('does not treat a TURN URL in hello as permission to send a reflexive candidate', async () => {
    const srflx: IceCandidateSignal = {
      candidate: 'candidate:1 1 UDP 1 203.0.113.8 20000 typ srflx',
      sdpMid: '0',
      sdpMLineIndex: 0,
    };
    const harness = setup(false, ['turn:evil.example:3478', 'turns:evil.example:5349']);
    harness.controller.onSignal({
      type: 'invite',
      callId: 'call-answer1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: false,
    });
    harness.controller.answer();
    await vi.waitFor(() => expect(harness.createPeer).toHaveBeenCalledWith([]));
    harness.emitIce(srflx);
    expect(harness.sent.ice).toEqual([]);
  });
});
