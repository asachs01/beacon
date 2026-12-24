import { describe, expect, it } from 'vitest';
import { initialCallState, reduceCall, signalToEvent, type CallEvent, type CallState } from './call-state';
import type { IntercomServerMessage } from './messages';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);

function apply(state: CallState, events: CallEvent[]): CallState {
  return events.reduce(reduceCall, state);
}

describe('call state machine', () => {
  it('walks a normal call from idle through ringing, connecting, in-call, and ended', () => {
    let state = initialCallState();
    expect(state.phase).toBe('idle');
    state = apply(state, [
      { type: 'start', callId: 'call-0001', peerDeviceId: B, dropIn: false },
    ]);
    expect(state).toMatchObject({ phase: 'ringing', role: 'caller', callId: 'call-0001', peerDeviceId: B, dropIn: false });

    state = reduceCall(state, { type: 'accept', callId: 'call-0001' });
    expect(state.phase).toBe('connecting');
    state = reduceCall(state, { type: 'answer', callId: 'call-0001' });
    expect(state.phase).toBe('in-call');
    state = reduceCall(state, { type: 'hangup', callId: 'call-0001' });
    expect(state).toMatchObject({ phase: 'ended', endReason: 'hangup' });
    state = reduceCall(state, { type: 'reset' });
    expect(state).toEqual(initialCallState());
  });

  it('rings a callee until they decline, and ignores a second call while ringing', () => {
    let state = reduceCall(initialCallState(), {
      type: 'incoming',
      callId: 'call-0002',
      peerDeviceId: A,
      dropIn: false,
    });
    expect(state).toMatchObject({ phase: 'ringing', role: 'callee', dropIn: false });
    const ignored = reduceCall(state, { type: 'incoming', callId: 'call-0003', peerDeviceId: B, dropIn: true });
    expect(ignored).toBe(state);
    state = reduceCall(state, { type: 'decline', callId: 'call-0002' });
    expect(state).toMatchObject({ phase: 'ended', endReason: 'decline' });
  });

  it('moves an allow-listed Pop In to connecting without a ring', () => {
    const state = reduceCall(initialCallState(), {
      type: 'incoming',
      callId: 'call-0004',
      peerDeviceId: A,
      dropIn: true,
    });
    expect(state).toMatchObject({ phase: 'connecting', role: 'callee', dropIn: true });
    expect(reduceCall(state, { type: 'answer', callId: 'call-0004' }).phase).toBe('in-call');
  });

  it('keeps a downgraded Pop In in ringing until someone answers', () => {
    let state = reduceCall(initialCallState(), {
      type: 'start',
      callId: 'call-0005',
      peerDeviceId: B,
      dropIn: true,
    });
    expect(state).toMatchObject({ phase: 'ringing', dropIn: true });
    state = reduceCall(state, {
      type: 'remote-ringing',
      callId: 'call-0005',
      peerDeviceId: B,
      dropIn: false,
      popInDowngraded: true,
    });
    expect(state).toMatchObject({ phase: 'ringing', dropIn: false });
    state = reduceCall(state, { type: 'timeout', callId: 'call-0005' });
    expect(state).toMatchObject({ phase: 'ended', endReason: 'timeout' });
  });

  it('does not leave ringing or in-call on a late or unrelated event', () => {
    const ringing = reduceCall(initialCallState(), {
      type: 'start',
      callId: 'call-0006',
      peerDeviceId: B,
      dropIn: false,
    });
    expect(reduceCall(ringing, { type: 'answer', callId: 'call-0006' })).toBe(ringing);
    expect(reduceCall(ringing, { type: 'hangup', callId: 'call-other' })).toBe(ringing);
    expect(reduceCall(ringing, { type: 'reset' })).toBe(ringing);
    const live = reduceCall(reduceCall(ringing, { type: 'accept', callId: 'call-0006' }), {
      type: 'answer',
      callId: 'call-0006',
    });
    expect(live.phase).toBe('in-call');
    expect(reduceCall(live, { type: 'decline', callId: 'call-0006' })).toBe(live);
    expect(reduceCall(live, { type: 'disconnect', callId: 'call-0006' }).endReason).toBe('disconnect');
  });

  it('maps relayed signaling onto those transitions and ignores media-only messages', () => {
    const invite: IntercomServerMessage = {
      type: 'invite',
      callId: 'call-0007',
      fromDeviceId: A,
      fromLabel: 'Kitchen',
      dropIn: false,
    };
    let state = reduceCall(initialCallState(), signalToEvent(invite, B)!);
    expect(state.phase).toBe('ringing');

    const offer: IntercomServerMessage = { type: 'offer', callId: 'call-0007', fromDeviceId: A, sdp: 'v=0' };
    const ice: IntercomServerMessage = {
      type: 'ice',
      callId: 'call-0007',
      fromDeviceId: A,
      candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 },
    };
    const limited: IntercomServerMessage = { type: 'error', code: 'rate_limited', callId: 'call-0007' };
    expect(signalToEvent(offer, B)).toBeNull();
    expect(signalToEvent(ice, B)).toBeNull();
    expect(signalToEvent(limited, B)).toBeNull();
    expect(reduceCall(state, { type: 'answer', callId: 'call-0007' })).toBe(state);

    const offline: IntercomServerMessage = { type: 'error', code: 'target_offline', callId: 'call-0007' };
    state = reduceCall(state, signalToEvent(offline, B)!);
    expect(state).toMatchObject({ phase: 'ended', endReason: 'unavailable' });

    const caller = reduceCall(initialCallState(), {
      type: 'start',
      callId: 'call-0008',
      peerDeviceId: B,
      dropIn: true,
    });
    const ringing: IntercomServerMessage = {
      type: 'ringing',
      callId: 'call-0008',
      targetDeviceId: B,
      dropIn: false,
      popInDowngraded: true,
    };
    const downgraded = reduceCall(caller, signalToEvent(ringing, A)!);
    expect(downgraded).toMatchObject({ phase: 'ringing', dropIn: false });
    const accepted: IntercomServerMessage = { type: 'accept', callId: 'call-0008', fromDeviceId: B, dropIn: false };
    const connecting = reduceCall(downgraded, signalToEvent(accepted, A)!);
    expect(connecting.phase).toBe('connecting');
    const answer: IntercomServerMessage = { type: 'answer', callId: 'call-0008', fromDeviceId: B, sdp: 'v=0' };
    expect(reduceCall(connecting, signalToEvent(answer, A)!).phase).toBe('in-call');
  });

  it('ends a caller when the callee is busy', () => {
    const state = reduceCall(initialCallState(), {
      type: 'start',
      callId: 'call-0009',
      peerDeviceId: B,
      dropIn: false,
    });
    const busy: IntercomServerMessage = { type: 'error', code: 'busy', callId: 'call-0009' };
    expect(reduceCall(state, signalToEvent(busy, A)!).endReason).toBe('busy');
    const kid: IntercomServerMessage = { type: 'error', code: 'kid_cannot_pop_in', callId: 'call-0009' };
    const camera: IntercomServerMessage = { type: 'error', code: 'camera_off', callId: 'call-0009' };
    expect(reduceCall(state, signalToEvent(kid, A)!).endReason).toBe('rejected');
    expect(reduceCall(state, signalToEvent(camera, A)!).endReason).toBe('camera_off');
  });
});
