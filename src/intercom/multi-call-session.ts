/**
 * Outbound multi-room Call / Pop In session.
 *
 * Places one invite per target room and keeps a separate WebRTC peer for
 * each. One shared microphone/camera feeds every peer. Individual rooms may
 * decline, time out, or hang up without tearing down the others. Hang up all
 * ends every remaining leg and releases the shared media.
 *
 * Incoming calls stay on the one-to-one CallController. This module is only
 * for the initiating display's outbound mesh (up to MAX_MESH_ROOMS peers).
 */

import {
  createCallController,
  type CallController,
  type CallPeer,
  type CallSnapshot,
  type CallTransport,
} from './call-controller';
import { callMediaConstraints } from './ice';
import type { IntercomServerMessage } from './messages';
import type { OutgoingPreview } from './pop-in-preview';

export const MAX_MESH_ROOMS = 4;

export interface MeshRoom {
  id: string;
  label: string;
}

export interface MeshLegSnapshot {
  callId: string;
  peerDeviceId: string;
  peerLabel: string;
  snapshot: CallSnapshot;
}

export type MeshSessionPhase = 'idle' | 'active' | 'ended';

export interface MultiCallSnapshot {
  phase: MeshSessionPhase;
  dropIn: boolean;
  muted: boolean;
  cameraMuted: boolean;
  cameraEnabled: boolean;
  kid: boolean;
  localStream: MediaStream | null;
  cameraLive: boolean;
  mediaError: boolean;
  legs: MeshLegSnapshot[];
}

export interface MultiCallSession {
  snapshot(): MultiCallSnapshot;
  /** True while this session owns callIds that should receive signaling. */
  handles(message: IntercomServerMessage): boolean;
  placeMany(rooms: MeshRoom[], popIn?: boolean): void;
  hangupAll(): void;
  hangupLeg(callId: string): void;
  dismiss(): void;
  toggleMute(): void;
  toggleCamera(): void;
  onSignal(message: IntercomServerMessage): void;
  /** Apply the latest hello so new legs inherit STUN / screen flags. */
  noteHello(message: Extract<IntercomServerMessage, { type: 'hello' }>): void;
}

function legIsOpen(snap: CallSnapshot): boolean {
  const phase = snap.state.phase;
  return phase === 'ringing' || phase === 'connecting' || phase === 'in-call';
}

export function createMultiCallSession(options: {
  transport: CallTransport;
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  createPeer: (stunUrls: readonly string[]) => CallPeer;
  newCallId: () => string;
  onChange?: (snapshot: MultiCallSnapshot) => void;
  schedule?: (fn: () => void, ms: number) => void;
  playChime?: () => void;
  openOutgoingPreview?: (camera: MediaStreamTrack) => OutgoingPreview;
}): MultiCallSession {
  const legs = new Map<string, { controller: CallController; peerLabel: string; peerDeviceId: string }>();
  let hello: Extract<IntercomServerMessage, { type: 'hello' }> | null = null;
  let sharedStream: MediaStream | null = null;
  let sharedOpening: Promise<MediaStream> | null = null;
  let dropIn = false;
  let muted = false;
  let cameraMuted = false;
  let phase: MeshSessionPhase = 'idle';
  let mediaError = false;

  function publish() {
    options.onChange?.(snapshot());
  }

  function releaseSharedMedia() {
    sharedOpening = null;
    sharedStream?.getTracks().forEach((track) => track.stop());
    sharedStream = null;
  }

  async function acquireSharedMedia(): Promise<MediaStream> {
    if (sharedStream) return sharedStream;
    if (sharedOpening) return sharedOpening;
    const cameraOn = hello?.screen?.cameraEnabled !== false;
    const opening = options.getUserMedia(callMediaConstraints(cameraOn)).catch(async (error) => {
      if (!cameraOn) throw error;
      console.warn('[beacon] intercom multi camera failed', error);
      return options.getUserMedia(callMediaConstraints(false));
    });
    sharedOpening = opening;
    try {
      const stream = await opening;
      if (sharedOpening !== opening) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error('multi-call media cancelled');
      }
      sharedStream = stream;
      if (muted) {
        stream.getAudioTracks().forEach((track) => {
          track.enabled = false;
        });
      }
      if (cameraMuted) {
        stream.getVideoTracks().forEach((track) => {
          track.enabled = false;
        });
      }
      return stream;
    } finally {
      if (sharedOpening === opening) sharedOpening = null;
    }
  }

  function snapshot(): MultiCallSnapshot {
    const list: MeshLegSnapshot[] = [];
    for (const [callId, leg] of legs) {
      list.push({
        callId,
        peerDeviceId: leg.peerDeviceId,
        peerLabel: leg.peerLabel,
        snapshot: leg.controller.snapshot(),
      });
    }
    const cameraEnabled = hello?.screen?.cameraEnabled !== false;
    const kid = hello?.screen?.kid === true;
    const anyOpen = list.some((leg) => legIsOpen(leg.snapshot));
    const anyMediaError = list.some((leg) => leg.snapshot.mediaError);
    return {
      phase: anyOpen ? 'active' : phase === 'idle' && list.length === 0 ? 'idle' : phase,
      dropIn,
      muted,
      cameraMuted,
      cameraEnabled,
      kid,
      localStream: sharedStream,
      cameraLive: Boolean(
        sharedStream
        && cameraEnabled
        && !cameraMuted
        && sharedStream.getVideoTracks().some((track) => track.readyState === 'live' && track.enabled),
      ),
      mediaError: mediaError || anyMediaError,
      legs: list,
    };
  }

  function pruneEnded() {
    let removed = false;
    for (const [callId, leg] of [...legs.entries()]) {
      const snap = leg.controller.snapshot();
      if (snap.state.phase === 'ended' || snap.state.phase === 'idle') {
        // Keep ended legs visible until dismiss / hangupAll clears the session,
        // but stop owning their peer once every leg has left the open phases.
        if (!legIsOpen(snap) && snap.state.phase === 'idle') {
          legs.delete(callId);
          removed = true;
        }
      }
    }
    const open = [...legs.values()].some((leg) => legIsOpen(leg.controller.snapshot()));
    if (!open && legs.size > 0) {
      phase = 'ended';
      releaseSharedMedia();
    } else if (!open && legs.size === 0) {
      phase = 'idle';
      releaseSharedMedia();
    }
    if (removed) publish();
  }

  function onLegChange() {
    const open = [...legs.values()].some((leg) => legIsOpen(leg.controller.snapshot()));
    if (!open && legs.size > 0) {
      phase = 'ended';
      releaseSharedMedia();
    }
    publish();
  }

  function createLeg(): CallController {
    const controller = createCallController({
      transport: options.transport,
      getUserMedia: options.getUserMedia,
      createPeer: options.createPeer,
      newCallId: options.newCallId,
      schedule: options.schedule,
      playChime: options.playChime,
      openOutgoingPreview: options.openOutgoingPreview,
      resolveLocalMedia: () => acquireSharedMedia(),
      ownLocalMedia: false,
      onChange: onLegChange,
    });
    if (hello) controller.onSignal(hello);
    return controller;
  }

  return {
    snapshot,
    handles(message) {
      if (message.type === 'hello') return false;
      if (!('callId' in message) || typeof message.callId !== 'string') return false;
      return legs.has(message.callId);
    },
    noteHello(message) {
      hello = message;
      for (const leg of legs.values()) leg.controller.onSignal(message);
      publish();
    },
    placeMany(rooms, popIn = false) {
      if (phase === 'active') return;
      const unique = [];
      const seen = new Set<string>();
      for (const room of rooms) {
        if (!room?.id || seen.has(room.id)) continue;
        seen.add(room.id);
        unique.push(room);
        if (unique.length >= MAX_MESH_ROOMS) break;
      }
      if (unique.length === 0) return;
      if (phase === 'ended') {
        legs.clear();
        mediaError = false;
      }
      dropIn = popIn === true;
      muted = false;
      cameraMuted = false;
      mediaError = false;
      phase = 'active';
      for (const room of unique) {
        const controller = createLeg();
        controller.place(room.id, room.label, popIn);
        const snap = controller.snapshot();
        const callId = snap.state.callId;
        if (!callId) continue;
        legs.set(callId, {
          controller,
          peerLabel: room.label,
          peerDeviceId: room.id,
        });
      }
      if (legs.size === 0) {
        phase = 'idle';
        releaseSharedMedia();
      }
      publish();
    },
    hangupAll() {
      if (phase !== 'active' && phase !== 'ended') return;
      for (const leg of [...legs.values()]) {
        const snap = leg.controller.snapshot();
        if (legIsOpen(snap)) leg.controller.hangup();
      }
      phase = 'ended';
      releaseSharedMedia();
      publish();
    },
    hangupLeg(callId) {
      const leg = legs.get(callId);
      if (!leg) return;
      if (legIsOpen(leg.controller.snapshot())) leg.controller.hangup();
      pruneEnded();
      onLegChange();
    },
    dismiss() {
      if (phase !== 'ended') return;
      for (const leg of legs.values()) leg.controller.dismiss();
      legs.clear();
      phase = 'idle';
      dropIn = false;
      muted = false;
      cameraMuted = false;
      mediaError = false;
      releaseSharedMedia();
      publish();
    },
    toggleMute() {
      if (!sharedStream) return;
      muted = !muted;
      sharedStream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
      publish();
    },
    toggleCamera() {
      if (!sharedStream) return;
      const tracks = sharedStream.getVideoTracks();
      if (tracks.length === 0) return;
      if (hello?.screen?.cameraEnabled === false) return;
      cameraMuted = !cameraMuted;
      tracks.forEach((track) => {
        track.enabled = !cameraMuted;
      });
      publish();
    },
    onSignal(message) {
      if (message.type === 'hello') {
        hello = message;
        for (const leg of legs.values()) leg.controller.onSignal(message);
        publish();
        return;
      }
      if (!('callId' in message) || typeof message.callId !== 'string') return;
      const leg = legs.get(message.callId);
      if (!leg) return;
      leg.controller.onSignal(message);
      const snap = leg.controller.snapshot();
      if (snap.mediaError) mediaError = true;
      onLegChange();
    },
  };
}

/** CSS modifier for the multi-tile stage: 1 → tiles-1 … 4 → tiles-4. */
export function multiTileModifier(activeTileCount: number): string {
  const count = Math.max(1, Math.min(MAX_MESH_ROOMS, Math.floor(activeTileCount) || 1));
  return `intercom-stage--tiles-${count}`;
}

/** Labels joined for "Calling A, B" / "In call with A, B". */
export function joinRoomLabels(labels: string[]): string {
  return labels.filter((label) => typeof label === 'string' && label.trim() !== '').join(', ');
}
