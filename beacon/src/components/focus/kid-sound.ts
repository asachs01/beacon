import type { KidCelebrationIntensity } from './kid-model';

type AudioCtor = typeof AudioContext;

function audioContext(): AudioContext | null {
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

/** A short sine chime. No audio files. Silent when the context cannot start. */
export function playKidChime(intensity: KidCelebrationIntensity): void {
  const ctx = audioContext();
  if (!ctx) return;
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = intensity === 'party' ? 784 : 659;
  const peak = intensity === 'calm' ? 0.03 : intensity === 'party' ? 0.08 : 0.05;
  gain.gain.setValueAtTime(peak, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.22);
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start();
  oscillator.stop(ctx.currentTime + 0.24);
  oscillator.onended = () => {
    void ctx.close();
  };
}
