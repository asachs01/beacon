/**
 * LAN peer connection for a Call.
 *
 * Uses the sanitized STUN list from the add-on. The default list is empty,
 * so the browser gathers host candidates only. This never sets a TURN URL,
 * username, or credential.
 */

import { peerConnectionConfig } from './ice';
import type { CallPeer } from './call-controller';
import type { IceCandidateSignal } from './messages';

export function createLanPeer(
  stunUrls: readonly string[],
  PeerConnection: typeof RTCPeerConnection = RTCPeerConnection,
): CallPeer {
  const config = peerConnectionConfig(stunUrls);
  const pc = new PeerConnection(config as RTCConfiguration);
  let onCandidate: (candidate: IceCandidateSignal) => void = () => {};
  let onStream: (stream: MediaStream) => void = () => {};
  const remote = new MediaStream();
  const senders = new Map<string, RTCRtpSender>();

  pc.onicecandidate = (event) => {
    if (!event.candidate) {
      onCandidate({ candidate: null, sdpMid: null, sdpMLineIndex: null });
      return;
    }
    onCandidate({
      candidate: event.candidate.candidate,
      sdpMid: event.candidate.sdpMid,
      sdpMLineIndex: event.candidate.sdpMLineIndex,
    });
  };
  pc.ontrack = (event) => {
    const tracks = event.streams[0]?.getTracks() ?? [event.track];
    for (const track of tracks) {
      if (!remote.getTracks().includes(track)) remote.addTrack(track);
    }
    onStream(remote);
  };

  return {
    addTrack(track, stream) {
      const sender = pc.addTrack(track, stream);
      if (sender) senders.set(track.kind, sender);
    },
    async replaceTrack(track) {
      const sender = senders.get(track.kind);
      if (!sender) throw new Error('no outgoing sender for this track');
      await sender.replaceTrack(track);
    },
    addStream(stream) {
      for (const track of stream.getTracks()) this.addTrack(track, stream);
    },
    async createOffer() {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      return pc.localDescription?.sdp ?? '';
    },
    async createAnswer() {
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      return pc.localDescription?.sdp ?? '';
    },
    async setRemoteDescription(type, sdp) {
      await pc.setRemoteDescription({ type, sdp });
    },
    async addIceCandidate(candidate) {
      if (!candidate.candidate) return;
      await pc.addIceCandidate({
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid,
        sdpMLineIndex: candidate.sdpMLineIndex,
      });
    },
    onIceCandidate(handler) {
      onCandidate = handler;
    },
    onRemoteStream(handler) {
      onStream = handler;
    },
    close() {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.close();
    },
  };
}
