/**
 * Pop In and Call signaling messages.
 *
 * The Beacon server relays these between the two devices in a call.
 * `dropIn: true` is a Pop In request. The add-on forwards that as
 * auto-connect only when the caller is not a kid screen, both cameras are
 * on, and the callee has Allow Pop In on. The client does not decide that.
 */

export interface IntercomScreen {
  allowPopIn: boolean;
  cameraEnabled: boolean;
  kid: boolean;
  /** Omitted means on. Only an explicit false hides the Call button. */
  showCallButton?: boolean;
}

export interface IceCandidateSignal {
  candidate: string | null;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}

export type IntercomClientMessage =
  | { type: 'invite'; callId: string; targetDeviceId: string; dropIn: boolean }
  | { type: 'accept'; callId: string }
  | { type: 'decline'; callId: string }
  | { type: 'hangup'; callId: string }
  | { type: 'offer'; callId: string; sdp: string }
  | { type: 'answer'; callId: string; sdp: string }
  | { type: 'ice'; callId: string; candidate: IceCandidateSignal };

export type IntercomErrorCode =
  | 'invalid_message'
  | 'message_too_large'
  | 'rate_limited'
  | 'not_in_call'
  | 'target_offline'
  | 'busy'
  | 'invalid_target'
  | 'call_id_taken'
  | 'not_a_device'
  | 'kid_cannot_pop_in'
  | 'camera_off'
  | 'unknown_device'
  | 'relay_forbidden'
  | 'lan_only';

export type IntercomServerMessage =
  | { type: 'hello'; deviceId: string; label: string; stunUrls: string[]; screen: IntercomScreen }
  | { type: 'invite'; callId: string; fromDeviceId: string; fromLabel: string; dropIn: boolean }
  | { type: 'ringing'; callId: string; targetDeviceId: string; dropIn: boolean; popInDowngraded: boolean }
  | { type: 'accept'; callId: string; fromDeviceId: string; dropIn: boolean }
  | { type: 'decline'; callId: string; fromDeviceId: string }
  | { type: 'hangup'; callId: string; fromDeviceId: string | null; reason: 'hangup' | 'timeout' | 'disconnect' }
  | { type: 'offer'; callId: string; fromDeviceId: string; sdp: string }
  | { type: 'answer'; callId: string; fromDeviceId: string; sdp: string }
  | { type: 'ice'; callId: string; fromDeviceId: string; candidate: IceCandidateSignal }
  | { type: 'error'; code: IntercomErrorCode; callId?: string };

export const CALL_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const DEVICE_ID_RE = /^[a-f0-9]{32}$/;
export const MAX_SDP_CHARS = 12_000;
export const MAX_ICE_CHARS = 2_000;

export const INTERCOM_SOCKET_PATH = '/beacon-ws/intercom';
