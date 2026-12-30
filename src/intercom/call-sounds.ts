/**
 * Synthesized intercom call cues (Web Audio API only — no MP3/WAV).
 *
 * Soft exponential envelopes avoid clicks. Failures are silent so a blocked
 * or missing AudioContext never interrupts call setup (Android WebView /
 * iOS WKWebView / headless tests).
 */

type AudioCtor = typeof AudioContext;

export interface CallSoundScheduler {
  interval(fn: () => void, ms: number): { clear(): void };
  timeout(fn: () => void, ms: number): { clear(): void };
}

export interface CallSoundPlayer {
  /** Repeating ringtone / outgoing ringback. Idempotent. */
  startRinging(): void;
  /** Stop ringtone immediately; safe if nothing is playing. */
  stopRinging(): void;
  /** Warm ascending two-tone when a normal call connects. */
  playConnected(): void;
  /** Distinct gentle chime when a Pop In drop-in begins. */
  playPopIn(): void;
  /** Soft descending two-tone when an active call ends. */
  playEnded(): void;
  /** Stop repeating sounds and abandon any shared context. */
  dispose(): void;
}

export interface CallSoundOptions {
  createContext?: () => AudioContext | null;
  schedule?: CallSoundScheduler;
  /** Peak gain for one-shot chimes (0–1). */
  volume?: number;
}

const RING_INTERVAL_MS = 2800;
const DEFAULT_VOLUME = 0.09;

function browserAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext
    || (window as Window & { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    return new Ctx();
  } catch {
    return null;
  }
}

function browserScheduler(): CallSoundScheduler {
  return {
    interval(fn, ms) {
      const id = setInterval(fn, ms);
      return { clear() { clearInterval(id); } };
    },
    timeout(fn, ms) {
      const id = setTimeout(fn, ms);
      return { clear() { clearTimeout(id); } };
    },
  };
}

/** Resume a suspended context (common before a user gesture / media unlock). */
async function ensureRunning(ctx: AudioContext): Promise<boolean> {
  try {
    if (ctx.state === 'suspended') await ctx.resume();
    return ctx.state === 'running' || ctx.state === 'suspended';
  } catch {
    return false;
  }
}

function tone(
  ctx: AudioContext,
  freq: number,
  at: number,
  duration: number,
  peak: number,
  type: OscillatorType = 'sine',
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const attack = Math.min(0.02, duration * 0.15);
  const release = Math.max(0.04, duration - attack);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + release);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(at);
  osc.stop(at + duration + 0.02);
}

function playTones(
  ctx: AudioContext,
  notes: Array<{ freq: number; offset: number; duration: number; peak: number }>,
): number {
  const start = ctx.currentTime + 0.01;
  let end = start;
  for (const note of notes) {
    const at = start + note.offset;
    tone(ctx, note.freq, at, note.duration, note.peak);
    end = Math.max(end, at + note.duration + 0.05);
  }
  return Math.max(0, (end - ctx.currentTime) * 1000) + 50;
}

function closeLater(ctx: AudioContext, schedule: CallSoundScheduler, ms: number): void {
  schedule.timeout(() => {
    void ctx.close().catch(() => { /* already closed */ });
  }, ms);
}

/**
 * Connected chime: brief ascending A5 → C6.
 * Distinct from Pop In (higher, friendlier) and from hang-up (descending).
 */
export function playConnectedChime(
  createContext: () => AudioContext | null = browserAudioContext,
  schedule: CallSoundScheduler = browserScheduler(),
  volume = DEFAULT_VOLUME,
): void {
  try {
    const ctx = createContext();
    if (!ctx) return;
    void ensureRunning(ctx).then((ok) => {
      if (!ok) {
        void ctx.close().catch(() => {});
        return;
      }
      const ms = playTones(ctx, [
        { freq: 880, offset: 0, duration: 0.18, peak: volume },
        { freq: 1046.5, offset: 0.16, duration: 0.22, peak: volume * 0.9 },
      ]);
      closeLater(ctx, schedule, ms);
    });
  } catch {
    /* Call setup must continue without audio. */
  }
}

/**
 * Pop In drop-in chime: two short ascending tones (A5 → D6).
 * Same character as the previous preview helper so rooms hear a drop-in.
 */
export function playPopInChime(
  createContext: () => AudioContext | null = browserAudioContext,
  schedule: CallSoundScheduler = browserScheduler(),
  volume = DEFAULT_VOLUME,
): void {
  try {
    const ctx = createContext();
    if (!ctx) return;
    void ensureRunning(ctx).then((ok) => {
      if (!ok) {
        void ctx.close().catch(() => {});
        return;
      }
      const ms = playTones(ctx, [
        { freq: 880, offset: 0, duration: 0.22, peak: volume * 0.9 },
        { freq: 1174.7, offset: 0.18, duration: 0.24, peak: volume },
      ]);
      closeLater(ctx, schedule, ms);
    });
  } catch {
    /* Preview / call still runs when the chime cannot play. */
  }
}

/** Hang-up: soft descending E5 → C5. */
export function playEndedChime(
  createContext: () => AudioContext | null = browserAudioContext,
  schedule: CallSoundScheduler = browserScheduler(),
  volume = DEFAULT_VOLUME * 0.85,
): void {
  try {
    const ctx = createContext();
    if (!ctx) return;
    void ensureRunning(ctx).then((ok) => {
      if (!ok) {
        void ctx.close().catch(() => {});
        return;
      }
      const ms = playTones(ctx, [
        { freq: 659.25, offset: 0, duration: 0.16, peak: volume },
        { freq: 523.25, offset: 0.14, duration: 0.22, peak: volume * 0.75 },
      ]);
      closeLater(ctx, schedule, ms);
    });
  } catch {
    /* Hang-up must not throw. */
  }
}

/** One ring cycle: two soft pulses (incoming ringtone / outgoing ringback). */
export function playRingPulse(
  createContext: () => AudioContext | null = browserAudioContext,
  schedule: CallSoundScheduler = browserScheduler(),
  volume = DEFAULT_VOLUME * 0.7,
): void {
  try {
    const ctx = createContext();
    if (!ctx) return;
    void ensureRunning(ctx).then((ok) => {
      if (!ok) {
        void ctx.close().catch(() => {});
        return;
      }
      const ms = playTones(ctx, [
        { freq: 440, offset: 0, duration: 0.28, peak: volume },
        { freq: 554.37, offset: 0.32, duration: 0.28, peak: volume * 0.85 },
      ]);
      closeLater(ctx, schedule, ms);
    });
  } catch {
    /* Ringing UI still shows without audio. */
  }
}

/** Stateful player: ringtone intervals stop reliably on answer / decline / hangup. */
export function createCallSounds(options: CallSoundOptions = {}): CallSoundPlayer {
  const createContext = options.createContext ?? browserAudioContext;
  const schedule = options.schedule ?? browserScheduler();
  const volume = options.volume ?? DEFAULT_VOLUME;
  let ringHandle: { clear(): void } | null = null;
  let disposed = false;

  function stopRinging() {
    ringHandle?.clear();
    ringHandle = null;
  }

  return {
    startRinging() {
      if (disposed) return;
      if (ringHandle) return;
      playRingPulse(createContext, schedule, volume * 0.7);
      ringHandle = schedule.interval(() => {
        if (disposed) {
          stopRinging();
          return;
        }
        playRingPulse(createContext, schedule, volume * 0.7);
      }, RING_INTERVAL_MS);
    },
    stopRinging,
    playConnected() {
      if (disposed) return;
      playConnectedChime(createContext, schedule, volume);
    },
    playPopIn() {
      if (disposed) return;
      playPopInChime(createContext, schedule, volume);
    },
    playEnded() {
      if (disposed) return;
      playEndedChime(createContext, schedule, volume * 0.85);
    },
    dispose() {
      disposed = true;
      stopRinging();
    },
  };
}

export const CALL_RING_INTERVAL_MS = RING_INTERVAL_MS;
