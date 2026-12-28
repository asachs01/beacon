import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CALL_RING_INTERVAL_MS,
  createCallSounds,
  playConnectedChime,
  playEndedChime,
  playPopInChime,
  playRingPulse,
  type CallSoundScheduler,
} from './call-sounds';

type FakeOsc = {
  type: string;
  frequency: { value: number };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
};

type FakeGain = {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
};

function fakeContext(state: AudioContextState = 'running') {
  const oscillators: FakeOsc[] = [];
  const gains: FakeGain[] = [];
  const ctx = {
    state,
    currentTime: 1,
    destination: {},
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    close: vi.fn(async () => {
      ctx.state = 'closed';
    }),
    createOscillator() {
      const osc: FakeOsc = {
        type: 'sine',
        frequency: { value: 0 },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    },
    createGain() {
      const gain: FakeGain = {
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    },
  };
  return { ctx: ctx as unknown as AudioContext, oscillators, gains, raw: ctx };
}

function trackingScheduler() {
  const intervals: Array<{ fn: () => void; ms: number; clear: ReturnType<typeof vi.fn> }> = [];
  const timeouts: Array<{ fn: () => void; ms: number; clear: ReturnType<typeof vi.fn> }> = [];
  const schedule: CallSoundScheduler = {
    interval(fn, ms) {
      const clear = vi.fn();
      intervals.push({ fn, ms, clear });
      return { clear };
    },
    timeout(fn, ms) {
      const clear = vi.fn();
      timeouts.push({ fn, ms, clear });
      return { clear };
    },
  };
  return { schedule, intervals, timeouts };
}

describe('intercom call sounds', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('plays connected, Pop In, end, and ring tones with envelope ramps', async () => {
    const connected = fakeContext();
    const popIn = fakeContext();
    const ended = fakeContext();
    const ring = fakeContext();
    const schedule = trackingScheduler().schedule;

    playConnectedChime(() => connected.ctx, schedule);
    playPopInChime(() => popIn.ctx, schedule);
    playEndedChime(() => ended.ctx, schedule);
    playRingPulse(() => ring.ctx, schedule);
    await vi.waitFor(() => expect(connected.oscillators.length).toBe(2));
    await vi.waitFor(() => expect(popIn.oscillators.length).toBe(2));
    await vi.waitFor(() => expect(ended.oscillators.length).toBe(2));
    await vi.waitFor(() => expect(ring.oscillators.length).toBe(2));

    expect(connected.oscillators.map((o) => o.frequency.value)).toEqual([880, 1046.5]);
    expect(popIn.oscillators.map((o) => o.frequency.value)).toEqual([880, 1174.7]);
    expect(ended.oscillators.map((o) => o.frequency.value)).toEqual([659.25, 523.25]);
    expect(connected.gains[0].gain.setValueAtTime).toHaveBeenCalled();
    expect(connected.gains[0].gain.exponentialRampToValueAtTime).toHaveBeenCalled();
    expect(connected.oscillators[0].start).toHaveBeenCalled();
    expect(connected.oscillators[0].stop).toHaveBeenCalled();
  });

  it('fails silently when AudioContext is unavailable', () => {
    expect(() => playConnectedChime(() => null)).not.toThrow();
    expect(() => playPopInChime(() => null)).not.toThrow();
    expect(() => playEndedChime(() => null)).not.toThrow();
    expect(() => playRingPulse(() => null)).not.toThrow();
  });

  it('resumes a suspended context before playing', async () => {
    const { ctx, raw, oscillators } = fakeContext('suspended');
    playConnectedChime(() => ctx, trackingScheduler().schedule);
    await vi.waitFor(() => expect(raw.resume).toHaveBeenCalled());
    await vi.waitFor(() => expect(oscillators.length).toBe(2));
  });

  it('starts a repeating ringtone and clears the interval on stop and dispose', () => {
    const created: ReturnType<typeof fakeContext>[] = [];
    const { schedule, intervals } = trackingScheduler();
    const player = createCallSounds({
      createContext: () => {
        const next = fakeContext();
        created.push(next);
        return next.ctx;
      },
      schedule,
    });

    player.startRinging();
    player.startRinging();
    expect(intervals).toHaveLength(1);
    expect(intervals[0].ms).toBe(CALL_RING_INTERVAL_MS);

    intervals[0].fn();
    expect(created.length).toBeGreaterThanOrEqual(2);

    player.stopRinging();
    expect(intervals[0].clear).toHaveBeenCalledTimes(1);

    player.startRinging();
    expect(intervals).toHaveLength(2);
    player.dispose();
    expect(intervals[1].clear).toHaveBeenCalledTimes(1);

    player.startRinging();
    player.playConnected();
    player.playPopIn();
    player.playEnded();
    expect(intervals).toHaveLength(2);
  });

  it('stopRinging is safe when nothing is playing', () => {
    const player = createCallSounds({
      createContext: () => null,
      schedule: trackingScheduler().schedule,
    });
    expect(() => player.stopRinging()).not.toThrow();
    player.startRinging();
    expect(() => player.stopRinging()).not.toThrow();
  });
});
