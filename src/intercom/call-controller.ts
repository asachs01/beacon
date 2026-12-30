/**
 * One Call or Pop In between two paired screens.
 *
 * A normal Call keeps the camera and microphone closed until this screen
 * places the call and the other screen answers, or this screen taps Answer.
 * A Pop In the add-on already accepted plays a chime on the receiving screen
 * and sends that screen's camera blurred for about three seconds. The blur
 * is applied before any frame leaves the device. The callee can hang up
 * during that preview. Video is requested only when this screen's camera is on.
 * A kid screen, or a screen with the camera off, cannot start a Pop In.
 */

import { createCallSounds, type CallSoundPlayer } from './call-sounds';
import { reduceCall, signalToEvent, initialCallState, type CallPhase, type CallState } from './call-state';
import { callMediaConstraints, outboundIceAllowed, sanitizeStunUrls } from './ice';
import type { IceCandidateSignal, IntercomServerMessage } from './messages';
import { cameraIsLive, openOutgoingPreview, POP_IN_PREVIEW_MS, type OutgoingPreview } from './pop-in-preview';

function warnIntercom(scope: string, error: unknown) {
  console.warn(`[beacon] intercom ${scope} failed`, error);
}

function outgoingCarrier(tracks: MediaStreamTrack[], fallback: MediaStream): MediaStream {
  if (typeof MediaStream !== 'function') return fallback;
  try {
    const stream = new MediaStream();
    for (const track of tracks) stream.addTrack(track);
    return stream;
  } catch {
    return fallback;
  }
}

export interface CallPeer {
  addStream(stream: MediaStream): void;
  addTrack(track: MediaStreamTrack, stream: MediaStream): void;
  replaceTrack(track: MediaStreamTrack): Promise<void>;
  createOffer(): Promise<string>;
  createAnswer(): Promise<string>;
  setRemoteDescription(type: 'offer' | 'answer', sdp: string): Promise<void>;
  addIceCandidate(candidate: IceCandidateSignal): Promise<void>;
  onIceCandidate(handler: (candidate: IceCandidateSignal) => void): void;
  onRemoteStream(handler: (stream: MediaStream) => void): void;
  close(): void;
}

export interface CallTransport {
  invite(callId: string, targetDeviceId: string, dropIn: boolean): boolean;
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
  kid: boolean;
  muted: boolean;
  /** True when this call has a local video track and the user turned it off. */
  cameraMuted: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  /** Receiving a Pop In, before this screen's camera is sent clear. */
  receivingPopIn: boolean;
  /** This screen is transmitting video. */
  cameraLive: boolean;
  mediaError: boolean;
}

export interface CallController {
  snapshot(): CallSnapshot;
  place(targetDeviceId: string, label: string, popIn?: boolean): void;
  answer(): void;
  decline(): void;
  hangup(): void;
  dismiss(): void;
  toggleMute(): void;
  toggleCamera(): void;
  onSignal(message: IntercomServerMessage): void;
}

export function createCallController(options: {
  transport: CallTransport;
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  createPeer: (stunUrls: readonly string[]) => CallPeer;
  newCallId: () => string;
  onChange?: (snapshot: CallSnapshot) => void;
  schedule?: (fn: () => void, ms: number) => void;
  /** Override Pop In chime (tests). Defaults to the shared Web Audio Pop In tone. */
  playChime?: () => void;
  /** Ringtone / connect / end cues. Injected in tests; created once by default. */
  sounds?: CallSoundPlayer;
  openOutgoingPreview?: (camera: MediaStreamTrack) => OutgoingPreview;
  /**
   * When set, use this stream instead of calling getUserMedia. Used by the
   * outbound multi-room mesh so every peer shares one microphone/camera.
   */
  resolveLocalMedia?: () => Promise<MediaStream>;
  /**
   * When false, ending the call does not stop local MediaStream tracks.
   * The multi-room session owns the shared stream and stops it once.
   */
  ownLocalMedia?: boolean;
}): CallController {
  const schedule = options.schedule ?? ((fn, ms) => {
    setTimeout(fn, ms);
  });
  const sounds = options.sounds ?? createCallSounds();
  const playChime = options.playChime ?? (() => sounds.playPopIn());
  let state = initialCallState();
  let peerLabel = '';
  let cameraEnabled = true;
  let kid = false;
  let allowReflexive = false;
  let stunUrls: readonly string[] = [];
  let localDeviceId = '';
  let muted = false;
  let cameraMuted = false;
  let localStream: MediaStream | null = null;
  let remoteStream: MediaStream | null = null;
  let receivingPopIn = false;
  let previewRevealed = false;
  let previewArmed = false;
  let mediaError = false;
  let peer: CallPeer | null = null;
  let pendingOffer: string | null = null;
  let pendingIce: IceCandidateSignal[] = [];
  let remoteSet = false;
  let serverAlreadyOpen = false;
  let opening: Promise<void> | null = null;
  let openingToken: object | null = null;
  let outgoing: OutgoingPreview | null = null;

  function snapshot(): CallSnapshot {
    return {
      state,
      peerLabel,
      cameraEnabled,
      kid,
      muted,
      cameraMuted,
      localStream,
      remoteStream,
      receivingPopIn,
      cameraLive: cameraIsLive(localStream, cameraEnabled) && !cameraMuted,
      mediaError,
    };
  }

  function publish() {
    options.onChange?.(snapshot());
  }

  function safeSound(label: string, run: () => void) {
    try {
      run();
    } catch (error) {
      warnIntercom(label, error);
    }
  }

  /**
   * Fire audio once per phase change. Ringtone starts on ringing, stops as
   * soon as the call leaves ringing. Connected / end chimes skip Pop In
   * (that path uses playChime) and skip failed invites that never left idle.
   */
  function applyCallSounds(from: CallPhase, next: CallState) {
    const to = next.phase;
    if (from === to) return;
    if (from === 'ringing' || to === 'ended' || to === 'idle') {
      safeSound('ring stop', () => sounds.stopRinging());
    }
    if (to === 'ringing') {
      safeSound('ring start', () => sounds.startRinging());
    }
    if (to === 'in-call' && !next.dropIn) {
      safeSound('connected', () => sounds.playConnected());
    }
    if (to === 'ended' && (from === 'connecting' || from === 'in-call')) {
      safeSound('ended', () => sounds.playEnded());
    }
  }

  function commit(next: CallState) {
    const from = state.phase;
    state = next;
    applyCallSounds(from, next);
  }

  function stopMedia() {
    previewRevealed = true;
    receivingPopIn = false;
    previewArmed = false;
    const held = outgoing;
    outgoing = null;
    held?.stop();
    peer?.close();
    peer = null;
    if (options.ownLocalMedia !== false) {
      localStream?.getTracks().forEach((track) => track.stop());
    }
    localStream = null;
    remoteStream = null;
    cameraMuted = false;
    pendingOffer = null;
    pendingIce = [];
    remoteSet = false;
    opening = null;
    openingToken = null;
    safeSound('ring stop', () => sounds.stopRinging());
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

  function armOutgoingPreview(callId: string) {
    if (previewArmed) return;
    previewArmed = true;
    schedule(() => revealOutgoing(callId), POP_IN_PREVIEW_MS);
  }

  function previewStillOpen(callId: string) {
    return state.callId === callId
      && state.phase !== 'ended'
      && state.phase !== 'idle'
      && !previewRevealed;
  }

  async function revealOutgoing(callId: string) {
    if (!previewStillOpen(callId)) return;
    const held = outgoing;
    const sender = peer;
    previewRevealed = true;
    receivingPopIn = false;
    outgoing = null;
    if (held && sender) {
      try {
        if (held.mode === 'canvas') {
          await sender.replaceTrack(held.camera);
          if (state.callId !== callId || state.phase === 'ended' || state.phase === 'idle') {
            held.stop();
            return;
          }
          held.releasePreview();
        } else {
          held.camera.enabled = true;
        }
      } catch (error) {
        warnIntercom('preview', error);
        outgoing = held;
        previewRevealed = false;
        receivingPopIn = true;
      }
    }
    publish();
  }

  function holdRemote(streamIn: MediaStream) {
    remoteStream = streamIn;
    publish();
  }

  async function openLocalMedia(): Promise<MediaStream> {
    if (!cameraEnabled) return options.getUserMedia(callMediaConstraints(false));
    try {
      return await options.getUserMedia(callMediaConstraints(true));
    } catch (error) {
      warnIntercom('camera', error);
      return options.getUserMedia(callMediaConstraints(false));
    }
  }

  async function ensureMedia() {
    if (peer || state.phase === 'ended' || state.phase === 'idle') return;
    if (opening) {
      await opening;
      return;
    }
    const token = {};
    openingToken = token;
    const run = (async () => {
      const shared = options.resolveLocalMedia != null;
      const stream = shared ? await options.resolveLocalMedia!() : await openLocalMedia();
      if (openingToken !== token || state.phase === 'ended' || state.phase === 'idle') {
        if (!shared) stream.getTracks().forEach((track) => track.stop());
        return;
      }
      localStream = stream;
      cameraMuted = false;
      if (!cameraEnabled && !shared) {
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
        holdRemote(streamIn);
      });
      const camera = cameraEnabled ? stream.getVideoTracks()[0] : undefined;
      if (receivingPopIn && camera) {
        const preview = (options.openOutgoingPreview ?? openOutgoingPreview)(camera);
        outgoing = preview;
        const sending = [...stream.getAudioTracks(), preview.track];
        const carrier = outgoingCarrier(sending, stream);
        for (const track of sending) next.addTrack(track, carrier);
        if (state.callId) armOutgoingPreview(state.callId);
      } else {
        next.addStream(stream);
        if (receivingPopIn && state.callId) armOutgoingPreview(state.callId);
      }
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
      commit(reduceCall(state, { type: 'hangup', callId: state.callId }));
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
    } catch (error) {
      warnIntercom('offer', error);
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
        commit(reduceCall(state, { type: 'answer', callId: state.callId }));
        publish();
      }
    } catch (error) {
      warnIntercom('answer', error);
      failMedia();
    }
  }

  function onSignal(message: IntercomServerMessage) {
    if (message.type === 'hello') {
      localDeviceId = message.deviceId;
      stunUrls = sanitizeStunUrls(message.stunUrls);
      allowReflexive = stunUrls.length > 0;
      cameraEnabled = message.screen?.cameraEnabled !== false;
      kid = message.screen?.kid === true;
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
      const event = signalToEvent(
        message.dropIn === true ? message : { ...message, dropIn: false },
        localDeviceId,
      );
      if (!event) return;
      commit(reduceCall(state, event));
      mediaError = false;
      if (message.dropIn === true && state.phase === 'connecting') {
        receivingPopIn = true;
        previewRevealed = false;
        previewArmed = false;
        remoteStream = null;
        safeSound('chime', playChime);
        publish();
        void ensureMedia().catch((error) => {
          warnIntercom('media', error);
          failMedia();
        });
        return;
      }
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
      }).catch((error) => {
        warnIntercom('remote description', error);
        failMedia();
      });
      const event = signalToEvent(message, localDeviceId);
      if (event) commit(reduceCall(state, event));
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
    commit(reduceCall(state, event));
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
    place(targetDeviceId, label, popIn = false) {
      if (state.phase !== 'idle' && state.phase !== 'ended') return;
      if (popIn && (kid || !cameraEnabled)) return;
      if (state.phase === 'ended') state = initialCallState();
      const callId = options.newCallId();
      const dropIn = popIn === true;
      commit(reduceCall(state, { type: 'start', callId, peerDeviceId: targetDeviceId, dropIn }));
      peerLabel = label;
      serverAlreadyOpen = false;
      receivingPopIn = false;
      previewRevealed = false;
      previewArmed = false;
      mediaError = false;
      const invited = options.transport.invite(callId, targetDeviceId, dropIn);
      if (!invited) {
        commit(reduceCall(state, { type: 'fail', callId, reason: 'unavailable' }));
      }
      publish();
    },
    answer() {
      if (state.phase !== 'ringing' || state.role !== 'callee' || !state.callId) return;
      if (!serverAlreadyOpen) options.transport.accept(state.callId);
      commit(reduceCall(state, { type: 'accept', callId: state.callId }));
      publish();
      const sdp = pendingOffer;
      pendingOffer = null;
      if (sdp) void sendAnswer(sdp);
      else void ensureMedia().catch((error) => {
        warnIntercom('media', error);
        failMedia();
      });
    },
    decline() {
      if (state.phase !== 'ringing' || state.role !== 'callee' || !state.callId) return;
      if (serverAlreadyOpen) options.transport.hangup(state.callId);
      else options.transport.decline(state.callId);
      commit(reduceCall(state, {
        type: serverAlreadyOpen ? 'hangup' : 'decline',
        callId: state.callId,
      }));
      stopMedia();
      publish();
    },
    hangup() {
      if (!state.callId || state.phase === 'idle' || state.phase === 'ended') return;
      options.transport.hangup(state.callId);
      commit(reduceCall(state, { type: 'hangup', callId: state.callId }));
      stopMedia();
      publish();
    },
    dismiss() {
      if (state.phase !== 'ended') return;
      commit(reduceCall(state, { type: 'reset' }));
      mediaError = false;
      peerLabel = '';
      receivingPopIn = false;
      previewRevealed = false;
      previewArmed = false;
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
    toggleCamera() {
      if (!localStream || !cameraEnabled) return;
      const tracks = localStream.getVideoTracks();
      if (tracks.length === 0) return;
      cameraMuted = !cameraMuted;
      tracks.forEach((track) => {
        track.enabled = !cameraMuted;
      });
      if (outgoing?.track && outgoing.track !== tracks[0]) {
        outgoing.track.enabled = !cameraMuted;
      }
      publish();
    },
    onSignal,
  };
}
