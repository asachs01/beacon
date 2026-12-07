/**
 * One Call between two paired screens.
 *
 * This places a ringing call only (`dropIn` is never sent). The camera and
 * microphone stay closed until this screen places the call or taps Answer.
 * Video is requested only when the add-on says this screen's camera is on.
 * Pop In's chime and blurred preview are not part of this controller.
 */

import { reduceCall, signalToEvent, initialCallState, type CallState } from './call-state';
import { callMediaConstraints, outboundIceAllowed, sanitizeStunUrls } from './ice';
import type { IceCandidateSignal, IntercomServerMessage } from './messages';

export interface CallPeer {
  addStream(stream: MediaStream): void;
  createOffer(): Promise<string>;
  createAnswer(): Promise<string>;
  setRemoteDescription(type: 'offer' | 'answer', sdp: string): Promise<void>;
  addIceCandidate(candidate: IceCandidateSignal): Promise<void>;
  onIceCandidate(handler: (candidate: IceCandidateSignal) => void): void;
  onRemoteStream(handler: (stream: MediaStream) => void): void;
  close(): void;
}

export interface CallTransport {
  invite(callId: string, targetDeviceId: string): boolean;
  accept(callId: string): boolean;
  decline(callId: string): boolean;
  hangup(callId: string): boolean;
  offer(callId: string, sdp: string): boolean;
  answer(callId: string, sdp: string): boolean;
  ice(callId: string, candidate: IceCandidateSignal): boolean;
}

export interface CallSnapshot {
  state: CallState;
  peerLabel: string;
  cameraEnabled: boolean;
  muted: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  mediaError: boolean;
}

export interface CallController {
  snapshot(): CallSnapshot;
  place(targetDeviceId: string, label: string): void;
  answer(): void;
  decline(): void;
  hangup(): void;
  dismiss(): void;
  toggleMute(): void;
  onSignal(message: IntercomServerMessage): void;
}

export function createCallController(options: {
  transport: CallTransport;
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  createPeer: (stunUrls: readonly string[]) => CallPeer;
  newCallId: () => string;
  onChange?: (snapshot: CallSnapshot) => void;
}): CallController {
  let state = initialCallState();
  let peerLabel = '';
  let cameraEnabled = false;
  let allowReflexive = false;
  let stunUrls: readonly string[] = [];
  let localDeviceId = '';
  let muted = false;
  let localStream: MediaStream | null = null;
  let remoteStream: MediaStream | null = null;
  let mediaError = false;
  let peer: CallPeer | null = null;
  let pendingOffer: string | null = null;
  let pendingIce: IceCandidateSignal[] = [];
  let remoteSet = false;
  let serverAlreadyOpen = false;
  let opening: Promise<void> | null = null;

  function snapshot(): CallSnapshot {
    return {
      state,
      peerLabel,
      cameraEnabled,
      muted,
      localStream,
      remoteStream,
      mediaError,
    };
  }

  function publish() {
    options.onChange?.(snapshot());
  }

  function stopMedia() {
    peer?.close();
    peer = null;
    localStream?.getTracks().forEach((track) => track.stop());
    localStream = null;
    remoteStream = null;
    pendingOffer = null;
    pendingIce = [];
    remoteSet = false;
    opening = null;
  }

  function iceAllowed(candidate: IceCandidateSignal): boolean {
    return outboundIceAllowed(candidate.candidate, allowReflexive);
  }

  async function flushIce() {
    if (!peer || !remoteSet) return;
    const queued = pendingIce;
    pendingIce = [];
    for (const candidate of queued) {
      if (!iceAllowed(candidate)) continue;
      await peer.addIceCandidate(candidate);
    }
  }

  async function ensureMedia() {
    if (peer) return;
    if (opening) {
      await opening;
      return;
    }
    const run = (async () => {
      const stream = await options.getUserMedia(callMediaConstraints(cameraEnabled));
      localStream = stream;
      if (!cameraEnabled) {
        stream.getVideoTracks().forEach((track) => {
          track.stop();
        });
      }
      const next = options.createPeer(stunUrls);
      next.onIceCandidate((candidate) => {
        if (!state.callId || !iceAllowed(candidate)) return;
        options.transport.ice(state.callId, candidate);
      });
      next.onRemoteStream((streamIn) => {
        remoteStream = streamIn;
        publish();
      });
      next.addStream(stream);
      peer = next;
      publish();
    })();
    opening = run;
    try {
      await run;
    } finally {
      if (opening === run) opening = null;
    }
  }

  function failMedia() {
    if (state.callId && state.phase !== 'idle' && state.phase !== 'ended') {
      options.transport.hangup(state.callId);
      state = reduceCall(state, { type: 'hangup', callId: state.callId });
    }
    stopMedia();
    mediaError = true;
    publish();
  }

  async function sendOffer() {
    try {
      await ensureMedia();
      if (!peer || !state.callId) return;
      const sdp = await peer.createOffer();
      options.transport.offer(state.callId, sdp);
    } catch {
      failMedia();
    }
  }

  async function sendAnswer(sdp: string) {
    try {
      await ensureMedia();
      if (!peer || !state.callId) return;
      await peer.setRemoteDescription('offer', sdp);
      remoteSet = true;
      await flushIce();
      const answer = await peer.createAnswer();
      options.transport.answer(state.callId, answer);
      if (state.phase === 'connecting') {
        state = reduceCall(state, { type: 'answer', callId: state.callId });
        publish();
      }
    } catch {
      failMedia();
    }
  }

  function onSignal(message: IntercomServerMessage) {
    if (message.type === 'hello') {
      localDeviceId = message.deviceId;
      stunUrls = sanitizeStunUrls(message.stunUrls);
      allowReflexive = stunUrls.length > 0;
      cameraEnabled = message.screen?.cameraEnabled === true;
      if (!cameraEnabled && localStream) {
        localStream.getVideoTracks().forEach((track) => {
          track.enabled = false;
          track.stop();
        });
      }
      publish();
      return;
    }

    if (message.type === 'invite') {
      serverAlreadyOpen = message.dropIn === true;
      peerLabel = message.fromLabel;
      const event = signalToEvent({ ...message, dropIn: false }, localDeviceId);
      if (!event) return;
      state = reduceCall(state, event);
      mediaError = false;
      publish();
      return;
    }

    if (message.type === 'offer') {
      if (state.phase === 'ringing') {
        pendingOffer = message.sdp;
        return;
      }
      if (state.phase === 'connecting' || state.phase === 'in-call') {
        void sendAnswer(message.sdp);
      }
      return;
    }

    if (message.type === 'answer') {
      if (!peer || !state.callId) return;
      void peer.setRemoteDescription('answer', message.sdp).then(async () => {
        remoteSet = true;
        await flushIce();
      }).catch(() => failMedia());
      const event = signalToEvent(message, localDeviceId);
      if (event) state = reduceCall(state, event);
      publish();
      return;
    }

    if (message.type === 'ice') {
      if (!iceAllowed(message.candidate)) return;
      if (!peer || !remoteSet) {
        pendingIce.push(message.candidate);
        return;
      }
      void peer.addIceCandidate(message.candidate).catch(() => { /* candidate can be stale */ });
      return;
    }

    const event = signalToEvent(message, localDeviceId);
    if (!event) return;
    const previous = state.phase;
    state = reduceCall(state, event);
    if (message.type === 'accept' && state.role === 'caller' && state.phase === 'connecting' && previous === 'ringing') {
      publish();
      void sendOffer();
      return;
    }
    if (state.phase === 'ended') stopMedia();
    publish();
  }

  return {
    snapshot,
    place(targetDeviceId, label) {
      if (state.phase !== 'idle' && state.phase !== 'ended') return;
      if (state.phase === 'ended') state = initialCallState();
      const callId = options.newCallId();
      state = reduceCall(state, { type: 'start', callId, peerDeviceId: targetDeviceId, dropIn: false });
      peerLabel = label;
      serverAlreadyOpen = false;
      mediaError = false;
      options.transport.invite(callId, targetDeviceId);
      publish();
    },
    answer() {
      if (state.phase !== 'ringing' || state.role !== 'callee' || !state.callId) return;
      if (!serverAlreadyOpen) options.transport.accept(state.callId);
      state = reduceCall(state, { type: 'accept', callId: state.callId });
      publish();
      const sdp = pendingOffer;
      pendingOffer = null;
      if (sdp) void sendAnswer(sdp);
      else void ensureMedia().catch(() => failMedia());
    },
    decline() {
      if (state.phase !== 'ringing' || state.role !== 'callee' || !state.callId) return;
      if (serverAlreadyOpen) options.transport.hangup(state.callId);
      else options.transport.decline(state.callId);
      state = reduceCall(state, {
        type: serverAlreadyOpen ? 'hangup' : 'decline',
        callId: state.callId,
      });
      stopMedia();
      publish();
    },
    hangup() {
      if (!state.callId || state.phase === 'idle' || state.phase === 'ended') return;
      options.transport.hangup(state.callId);
      state = reduceCall(state, { type: 'hangup', callId: state.callId });
      stopMedia();
      publish();
    },
    dismiss() {
      if (state.phase !== 'ended') return;
      state = reduceCall(state, { type: 'reset' });
      mediaError = false;
      peerLabel = '';
      publish();
    },
    toggleMute() {
      if (!localStream) return;
      muted = !muted;
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
      publish();
    },
    onSignal,
  };
}
