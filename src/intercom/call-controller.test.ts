import { describe, expect, it, vi } from 'vitest';
import { createCallController, type CallPeer } from './call-controller';
import type { CallSoundPlayer } from './call-sounds';
import type { IceCandidateSignal } from './messages';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const CALL = 'call-ring1';

function mediaStream(constraints: MediaStreamConstraints) {
  const kinds: Array<'audio' | 'video'> = [];
  if (constraints.audio) kinds.push('audio');
  if (constraints.video) kinds.push('video');
  const all = kinds.map((kind) => ({ kind, enabled: true, readyState: 'live', stop: vi.fn() }));
  return {
    getTracks: () => all,
    getAudioTracks: () => all.filter((track) => track.kind === 'audio'),
    getVideoTracks: () => all.filter((track) => track.kind === 'video'),
  } as unknown as MediaStream;
}

function setup(
  cameraEnabled = false,
  stunUrls: string[] = [],
  kid = false,
  previewMode: 'canvas' | 'disabled' = 'canvas',
  inviteOk = true,
) {
  const sent = {
    invite: [] as Array<[string, string, boolean]>,
    accept: [] as string[],
    decline: [] as string[],
    hangup: [] as string[],
    offer: [] as string[],
    answer: [] as string[],
    ice: [] as IceCandidateSignal[],
  };
  const added: IceCandidateSignal[] = [];
  const addedTracks: MediaStreamTrack[] = [];
  const replacedTracks: MediaStreamTrack[] = [];
  let emitIce: (candidate: IceCandidateSignal) => void = () => {};
  let emitRemote: (stream: MediaStream) => void = () => {};
  const scheduled: Array<{ fn: () => void | Promise<void>; ms: number }> = [];
  const playChime = vi.fn();
  const sounds: CallSoundPlayer = {
    startRinging: vi.fn(),
    stopRinging: vi.fn(),
    playConnected: vi.fn(),
    playPopIn: vi.fn(),
    playEnded: vi.fn(),
    dispose: vi.fn(),
  };
  let previewCamera: MediaStreamTrack | null = null;
  const canvasTrack = {
    kind: 'video',
    enabled: true,
    readyState: 'live',
    stop: vi.fn(),
  } as unknown as MediaStreamTrack;
  const peer: CallPeer = {
    addStream: vi.fn(),
    addTrack: vi.fn((track: MediaStreamTrack) => {
      addedTracks.push(track);
    }),
    replaceTrack: vi.fn(async (track: MediaStreamTrack) => {
      replacedTracks.push(track);
    }),
    createOffer: vi.fn(async () => 'offer-sdp'),
    createAnswer: vi.fn(async () => 'answer-sdp'),
    setRemoteDescription: vi.fn(async () => {}),
    addIceCandidate: vi.fn(async (candidate: IceCandidateSignal) => {
      added.push(candidate);
    }),
    onIceCandidate(handler) {
      emitIce = handler;
    },
    onRemoteStream(handler) {
      emitRemote = handler;
    },
    close: vi.fn(),
  };
  const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => mediaStream(constraints));
  const createPeer = vi.fn(() => peer);
  const controller = createCallController({
    transport: {
      invite: (callId, targetDeviceId, dropIn) => {
        sent.invite.push([callId, targetDeviceId, dropIn]);
        return inviteOk;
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
    schedule(fn, ms) {
      scheduled.push({ fn, ms });
    },
    playChime,
    sounds,
    openOutgoingPreview(camera) {
      previewCamera = camera;
      if (previewMode === 'disabled') {
        camera.enabled = false;
        return {
          track: camera,
          camera,
          mode: 'disabled' as const,
          releasePreview() {},
          stop() { camera.stop(); },
        };
      }
      return {
        track: canvasTrack,
        camera,
        mode: 'canvas' as const,
        releasePreview() { canvasTrack.stop(); },
        stop() {
          canvasTrack.stop();
          camera.stop();
        },
      };
    },
  });
  controller.onSignal({
    type: 'hello',
    deviceId: A,
    label: 'Kitchen',
    stunUrls,
    screen: { allowPopIn: false, cameraEnabled, kid },
  });
  return {
    controller,
    sent,
    getUserMedia,
    createPeer,
    added,
    emitIce: (candidate: IceCandidateSignal) => emitIce(candidate),
    emitRemote: (stream: MediaStream) => emitRemote(stream),
    scheduled,
    playChime,
    sounds,
    addedTracks,
    replacedTracks,
    canvasTrack,
    previewCamera: () => previewCamera,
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
    expect(sent.invite).toEqual([[CALL, B, false]]);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(createPeer).not.toHaveBeenCalled();

    controller.onSignal({ type: 'accept', callId: CALL, fromDeviceId: B, dropIn: false });
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false }));
    await vi.waitFor(() => expect(createPeer).toHaveBeenCalledWith([]));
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

  it('does not stay in ringing when invite returns false', () => {
    const { controller, sent, getUserMedia } = setup(false, [], false, 'canvas', false);
    controller.place(B, 'Den');
    expect(sent.invite).toEqual([[CALL, B, false]]);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(controller.snapshot().state).toMatchObject({ phase: 'ended', endReason: 'unavailable' });
  });

  it('hangs up a ringing call without opening the camera', () => {
    const { controller, sent, getUserMedia } = setup(false);
    controller.place(B, 'Den');
    controller.hangup();
    expect(sent.hangup).toEqual([CALL]);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(controller.snapshot().state.phase).toBe('ended');
  });

  it('sends a blurred canvas track, then swaps in the camera after the preview', async () => {
    const { controller, sent, getUserMedia, playChime, scheduled, addedTracks, replacedTracks, canvasTrack, previewCamera } = setup(true);
    controller.onSignal({
      type: 'invite',
      callId: 'call-popin1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: true,
    });
    expect(controller.snapshot().state.phase).toBe('connecting');
    expect(controller.snapshot().receivingPopIn).toBe(true);
    expect(playChime).toHaveBeenCalledOnce();
    expect(sent.accept).toEqual([]);
    await vi.waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: { facingMode: 'user' } });
    });
    await vi.waitFor(() => expect(previewCamera()).toBeTruthy());
    const camera = previewCamera();
    expect(camera).toBeTruthy();
    expect(addedTracks.filter((track) => track.kind === 'video')).toEqual([canvasTrack]);
    expect(addedTracks).not.toContain(camera);
    expect(replacedTracks).toEqual([]);
    expect(scheduled).toEqual([{ fn: expect.any(Function), ms: 3000 }]);
    expect(controller.snapshot().cameraLive).toBe(true);

    await scheduled[0].fn();
    expect(replacedTracks).toEqual([camera]);
    expect(controller.snapshot().receivingPopIn).toBe(false);
    expect(controller.snapshot().cameraLive).toBe(true);
    expect(sent.hangup).toEqual([]);
  });

  it('keeps the camera disabled until the preview ends when canvas blur is unavailable', async () => {
    const { controller, getUserMedia, scheduled, addedTracks, replacedTracks, previewCamera } = setup(true, [], false, 'disabled');
    controller.onSignal({
      type: 'invite',
      callId: 'call-popin1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: true,
    });
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    await vi.waitFor(() => expect(previewCamera()).toBeTruthy());
    const camera = previewCamera();
    expect(camera?.enabled).toBe(false);
    expect(addedTracks.filter((track) => track.kind === 'video')).toEqual([camera]);
    expect(replacedTracks).toEqual([]);
    expect(scheduled[0].ms).toBe(3000);

    await scheduled[0].fn();
    expect(camera?.enabled).toBe(true);
    expect(replacedTracks).toEqual([]);
  });

  it('does not enable a fallback camera track when the preview is ended early', async () => {
    const { controller, getUserMedia, scheduled, replacedTracks, previewCamera } = setup(true, [], false, 'disabled');
    controller.onSignal({
      type: 'invite',
      callId: 'call-popin1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: true,
    });
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    await vi.waitFor(() => expect(previewCamera()).toBeTruthy());
    const camera = previewCamera();
    expect(camera?.enabled).toBe(false);
    controller.hangup();
    await scheduled[0].fn();
    expect(camera?.enabled).toBe(false);
    expect(replacedTracks).toEqual([]);
    expect(camera?.stop).toHaveBeenCalled();
  });

  it('lets the callee end a Pop In during the blurred preview', async () => {
    const { controller, sent, getUserMedia, scheduled, addedTracks, replacedTracks, canvasTrack, previewCamera } = setup(true);
    controller.onSignal({
      type: 'invite',
      callId: 'call-popin1',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: true,
    });
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    await vi.waitFor(() => expect(previewCamera()).toBeTruthy());
    const camera = previewCamera();
    expect(addedTracks.filter((track) => track.kind === 'video')).toEqual([canvasTrack]);
    expect(addedTracks).not.toContain(camera);

    controller.hangup();
    expect(sent.hangup).toEqual(['call-popin1']);
    expect(sent.accept).toEqual([]);
    expect(sent.decline).toEqual([]);
    expect(replacedTracks).toEqual([]);
    expect(addedTracks).not.toContain(camera);
    expect(camera?.stop).toHaveBeenCalled();
    expect(controller.snapshot().state.phase).toBe('ended');
    expect(controller.snapshot().cameraLive).toBe(false);

    await scheduled[0].fn();
    expect(replacedTracks).toEqual([]);
    expect(controller.snapshot().state.phase).toBe('ended');
  });

  it('does not start a Pop In from a kid screen or with the camera off', () => {
    const kid = setup(true, [], true);
    kid.controller.place(B, 'Den', true);
    expect(kid.sent.invite).toEqual([]);
    expect(kid.playChime).not.toHaveBeenCalled();

    const cameraOff = setup(false);
    cameraOff.controller.place(B, 'Den', true);
    expect(cameraOff.sent.invite).toEqual([]);
    expect(cameraOff.getUserMedia).not.toHaveBeenCalled();

    const allowed = setup(true);
    allowed.controller.place(B, 'Den', true);
    expect(allowed.sent.invite).toEqual([[CALL, B, true]]);
    expect(allowed.getUserMedia).not.toHaveBeenCalled();
    expect(allowed.playChime).not.toHaveBeenCalled();
  });

  it('rings a downgraded Pop In and leaves the camera closed until Answer', () => {
    const { controller, getUserMedia, playChime } = setup(true);
    controller.onSignal({
      type: 'invite',
      callId: 'call-ring2',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: false,
    });
    expect(controller.snapshot().state.phase).toBe('ringing');
    expect(controller.snapshot().receivingPopIn).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(playChime).not.toHaveBeenCalled();
  });

  it('declines a normal ring and keeps a camera-off Pop In audio only', async () => {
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
    expect(popIn.sent.accept).toEqual([]);
    await vi.waitFor(() => {
      expect(popIn.getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
    });
    expect(popIn.controller.snapshot().cameraLive).toBe(false);
    popIn.controller.hangup();
    expect(popIn.sent.hangup).toEqual(['call-popin1']);
    expect(popIn.sent.decline).toEqual([]);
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

  it('asks for video by default and falls back to audio when the camera cannot open', async () => {
    const fallback = setup(true);
    fallback.getUserMedia
      .mockRejectedValueOnce(new Error('camera blocked'))
      .mockImplementation(async (constraints: MediaStreamConstraints) => mediaStream(constraints));
    fallback.controller.place(B, 'Den');
    fallback.controller.onSignal({ type: 'accept', callId: CALL, fromDeviceId: B, dropIn: false });
    await vi.waitFor(() => expect(fallback.sent.offer).toEqual(['offer-sdp']));
    expect(fallback.getUserMedia).toHaveBeenNthCalledWith(1, { audio: true, video: { facingMode: 'user' } });
    expect(fallback.getUserMedia).toHaveBeenNthCalledWith(2, { audio: true, video: false });
    expect(fallback.controller.snapshot().cameraLive).toBe(false);
    expect(fallback.controller.snapshot().state.phase).toBe('connecting');

    const missing = setup(true);
    missing.controller.onSignal({
      type: 'hello',
      deviceId: A,
      label: 'Kitchen',
      stunUrls: [],
      screen: { allowPopIn: false, kid: false } as { allowPopIn: boolean; cameraEnabled: boolean; kid: boolean },
    });
    missing.controller.place(B, 'Den');
    missing.controller.onSignal({ type: 'accept', callId: CALL, fromDeviceId: B, dropIn: false });
    await vi.waitFor(() => {
      expect(missing.getUserMedia).toHaveBeenCalledWith({ audio: true, video: { facingMode: 'user' } });
    });
  });

  it('toggles the local camera track and cameraLive during a call', async () => {
    const { controller, getUserMedia } = setup(true);
    controller.place(B, 'Den');
    controller.onSignal({ type: 'accept', callId: CALL, fromDeviceId: B, dropIn: false });
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    await vi.waitFor(() => expect(controller.snapshot().localStream).toBeTruthy());
    const track = controller.snapshot().localStream?.getVideoTracks()[0];
    expect(track?.enabled).toBe(true);
    expect(controller.snapshot().cameraLive).toBe(true);
    expect(controller.snapshot().cameraMuted).toBe(false);

    controller.toggleCamera();
    expect(track?.enabled).toBe(false);
    expect(controller.snapshot().cameraMuted).toBe(true);
    expect(controller.snapshot().cameraLive).toBe(false);

    controller.toggleCamera();
    expect(track?.enabled).toBe(true);
    expect(controller.snapshot().cameraMuted).toBe(false);
    expect(controller.snapshot().cameraLive).toBe(true);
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

  it('rings while calling, stops on answer, plays connected, then end on hangup', async () => {
    const { controller, sounds, getUserMedia } = setup(false);
    controller.place(B, 'Den');
    expect(sounds.startRinging).toHaveBeenCalledTimes(1);
    expect(sounds.playConnected).not.toHaveBeenCalled();

    controller.onSignal({ type: 'accept', callId: CALL, fromDeviceId: B, dropIn: false });
    expect(sounds.stopRinging).toHaveBeenCalled();
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    await vi.waitFor(() => expect(controller.snapshot().localStream).toBeTruthy());
    controller.onSignal({ type: 'answer', callId: CALL, sdp: 'answer-sdp' });
    expect(controller.snapshot().state.phase).toBe('in-call');
    expect(sounds.playConnected).toHaveBeenCalledTimes(1);
    expect(sounds.playEnded).not.toHaveBeenCalled();

    controller.hangup();
    expect(sounds.playEnded).toHaveBeenCalledTimes(1);
    expect(sounds.stopRinging).toHaveBeenCalled();
  });

  it('stops the ringtone on decline without an end chime', () => {
    const { controller, sounds } = setup(false);
    controller.onSignal({
      type: 'invite',
      callId: 'call-ring3',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: false,
    });
    expect(sounds.startRinging).toHaveBeenCalledTimes(1);
    controller.decline();
    expect(sounds.stopRinging).toHaveBeenCalled();
    expect(sounds.playEnded).not.toHaveBeenCalled();
    expect(sounds.playConnected).not.toHaveBeenCalled();
  });

  it('plays Pop In chime without ringtone or connected tone, then end on hangup', async () => {
    const { controller, sounds, playChime, getUserMedia } = setup(true);
    controller.onSignal({
      type: 'invite',
      callId: 'call-popin-sound',
      fromDeviceId: B,
      fromLabel: 'Den',
      dropIn: true,
    });
    expect(playChime).toHaveBeenCalledOnce();
    expect(sounds.startRinging).not.toHaveBeenCalled();
    expect(sounds.playConnected).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    expect(controller.snapshot().state.phase).toBe('connecting');
    expect(sounds.playConnected).not.toHaveBeenCalled();
    controller.hangup();
    expect(sounds.playEnded).toHaveBeenCalledTimes(1);
  });

  it('stops ringing immediately when an invite fails', () => {
    const { controller, sounds } = setup(false, [], false, 'canvas', false);
    controller.place(B, 'Den');
    expect(sounds.startRinging).toHaveBeenCalledTimes(1);
    expect(sounds.stopRinging).toHaveBeenCalled();
    expect(sounds.playEnded).not.toHaveBeenCalled();
  });
});
