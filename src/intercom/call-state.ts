/**
 * One-to-one Pop In and Call state machine.
 *
 * idle → ringing → connecting → in-call → ended
 *
 * A Pop In the add-on has already authorized skips ringing on that device
 * and goes straight to connecting. The call screen then chimes and sends
 * its own camera blurred for about three seconds. A normal Call stays
 * ringing until Answer. This module does not touch the camera or microphone.
 *
 * Feed server messages through `signalToEvent`. Dispatch `start` locally
 * when this device places the call so a setup error (`target_offline`,
 * `busy`) matches the open call and moves it to ended.
 */

import type { IntercomServerMessage } from './messages';

export type CallPhase = 'idle' | 'ringing' | 'connecting' | 'in-call' | 'ended';
export type CallRole = 'caller' | 'callee';
export type CallEndReason =
  | 'decline'
  | 'hangup'
  | 'timeout'
  | 'disconnect'
  | 'busy'
  | 'unavailable'
  | 'rejected'
  | 'camera_off';

export interface CallState {
  phase: CallPhase;
  role: CallRole | null;
  callId: string | null;
  peerDeviceId: string | null;
  dropIn: boolean;
  endReason: CallEndReason | null;
}

export type CallEvent =
  | { type: 'start'; callId: string; peerDeviceId: string; dropIn: boolean }
  | { type: 'incoming'; callId: string; peerDeviceId: string; dropIn: boolean }
  | { type: 'remote-ringing'; callId: string; peerDeviceId: string; dropIn: boolean; popInDowngraded: boolean }
  | { type: 'accept'; callId: string }
  | { type: 'decline'; callId: string }
  | { type: 'hangup'; callId: string }
  | { type: 'timeout'; callId: string }
  | { type: 'disconnect'; callId: string }
  | { type: 'answer'; callId: string }
  | { type: 'fail'; callId: string; reason: 'busy' | 'unavailable' | 'rejected' | 'camera_off' }
  | { type: 'reset' };

export function initialCallState(): CallState {
  return {
    phase: 'idle',
    role: null,
    callId: null,
    peerDeviceId: null,
    dropIn: false,
    endReason: null,
  };
}

export function reduceCall(state: CallState, event: CallEvent): CallState {
  if (event.type === 'reset') {
    return state.phase === 'ended' ? initialCallState() : state;
  }

  if (event.type === 'start' || event.type === 'incoming' || event.type === 'remote-ringing') {
    if (!event.callId || !event.peerDeviceId) return state;
  }

  if (event.type === 'start') {
    if (state.phase !== 'idle' && state.phase !== 'ended') return state;
    return begin('caller', event, 'ringing');
  }

  if (event.type === 'incoming') {
    if (state.phase !== 'idle' && state.phase !== 'ended') return state;
    return begin('callee', event, event.dropIn ? 'connecting' : 'ringing');
  }

  if (event.type === 'remote-ringing') {
    const dropIn = event.popInDowngraded ? false : event.dropIn;
    if (state.phase === 'idle' || state.phase === 'ended') {
      return begin('caller', { ...event, dropIn }, 'ringing');
    }
    if (state.phase === 'ringing' && state.callId === event.callId) {
      return { ...state, dropIn };
    }
    return state;
  }

  if (!('callId' in event) || state.callId !== event.callId) return state;

  switch (state.phase) {
    case 'ringing':
      if (event.type === 'accept') return { ...state, phase: 'connecting' };
      if (event.type === 'decline') return end(state, 'decline');
      if (event.type === 'hangup') return end(state, 'hangup');
      if (event.type === 'timeout') return end(state, 'timeout');
      if (event.type === 'disconnect') return end(state, 'disconnect');
      if (event.type === 'fail') return end(state, event.reason);
      return state;
    case 'connecting':
      if (event.type === 'answer') return { ...state, phase: 'in-call' };
      if (event.type === 'hangup') return end(state, 'hangup');
      if (event.type === 'disconnect') return end(state, 'disconnect');
      if (event.type === 'timeout') return end(state, 'timeout');
      if (event.type === 'fail') return end(state, event.reason);
      return state;
    case 'in-call':
      if (event.type === 'hangup') return end(state, 'hangup');
      if (event.type === 'disconnect') return end(state, 'disconnect');
      return state;
    default:
      return state;
  }
}

/**
 * Map a relayed server message onto a state-machine event.
 * Offer, ICE, hello, and non-terminal errors (rate limit, size) do not
 * move the call. Returns null when the message is not a phase change.
 */
export function signalToEvent(message: IntercomServerMessage, localDeviceId: string): CallEvent | null {
  switch (message.type) {
    case 'invite':
      if (message.fromDeviceId === localDeviceId) return null;
      return {
        type: 'incoming',
        callId: message.callId,
        peerDeviceId: message.fromDeviceId,
        dropIn: message.dropIn === true,
      };
    case 'ringing':
      return {
        type: 'remote-ringing',
        callId: message.callId,
        peerDeviceId: message.targetDeviceId,
        dropIn: message.dropIn === true,
        popInDowngraded: message.popInDowngraded === true,
      };
    case 'accept':
      return { type: 'accept', callId: message.callId };
    case 'decline':
      return { type: 'decline', callId: message.callId };
    case 'hangup':
      if (message.reason === 'timeout') return { type: 'timeout', callId: message.callId };
      if (message.reason === 'disconnect') return { type: 'disconnect', callId: message.callId };
      return { type: 'hangup', callId: message.callId };
    case 'answer':
      return { type: 'answer', callId: message.callId };
    case 'error':
      if (!message.callId) return null;
      if (message.code === 'busy') return { type: 'fail', callId: message.callId, reason: 'busy' };
      if (message.code === 'target_offline' || message.code === 'invalid_target' || message.code === 'unknown_device') {
        return { type: 'fail', callId: message.callId, reason: 'unavailable' };
      }
      if (message.code === 'camera_off') {
        return { type: 'fail', callId: message.callId, reason: 'camera_off' };
      }
      if (
        message.code === 'call_id_taken'
        || message.code === 'kid_cannot_pop_in'
        || message.code === 'relay_forbidden'
        || message.code === 'lan_only'
      ) {
        return { type: 'fail', callId: message.callId, reason: 'rejected' };
      }
      return null;
    default:
      return null;
  }
}

function begin(
  role: CallRole,
  event: { callId: string; peerDeviceId: string; dropIn: boolean },
  phase: CallPhase,
): CallState {
  return {
    phase,
    role,
    callId: event.callId,
    peerDeviceId: event.peerDeviceId,
    dropIn: event.dropIn,
    endReason: null,
  };
}

function end(state: CallState, reason: CallEndReason): CallState {
  return { ...state, phase: 'ended', endReason: reason };
}
