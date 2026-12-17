import type { TranslationKey } from '../i18n/translations/en';

export type SoundName = 'beep' | 'chime' | 'alarm' | 'kitchen' | 'gentle';

export const TIMER_SOUND_STORAGE_KEY = 'beacon-timer-sound';

export const SOUND_OPTIONS: { key: SoundName; labelKey: TranslationKey }[] = [
  { key: 'chime', labelKey: 'timer.soundChime' },
  { key: 'beep', labelKey: 'timer.soundBeep' },
  { key: 'alarm', labelKey: 'timer.soundAlarm' },
  { key: 'kitchen', labelKey: 'timer.soundKitchen' },
  { key: 'gentle', labelKey: 'timer.soundGentle' },
];

export const ALARM_REPEAT_MS = 2500;

export function getStoredSound(): SoundName {
  try {
    const v = localStorage.getItem(TIMER_SOUND_STORAGE_KEY);
    if (v && SOUND_OPTIONS.some((o) => o.key === v)) return v as SoundName;
  } catch { /* ignore */ }
  return 'chime';
}

export function storeSound(sound: SoundName): void {
  try {
    localStorage.setItem(TIMER_SOUND_STORAGE_KEY, sound);
  } catch { /* ignore */ }
}

/** Play a single instance of the chosen sound. Returns the AudioContext so it can be closed. */
export function playSoundOnce(sound: SoundName): AudioContext | null {
  try {
    const ctx = new AudioContext();
    const gain = ctx.createGain();
    gain.connect(ctx.destination);

    const now = ctx.currentTime;

    if (sound === 'beep') {
      const osc = ctx.createOscillator();
      osc.connect(gain);
      osc.frequency.value = 880;
      osc.type = 'sine';
      gain.gain.value = 0.3;
      gain.gain.setValueAtTime(0.3, now);
      gain.gain.setValueAtTime(0, now + 0.15);
      gain.gain.setValueAtTime(0.3, now + 0.25);
      gain.gain.setValueAtTime(0, now + 0.4);
      gain.gain.setValueAtTime(0.3, now + 0.5);
      gain.gain.setValueAtTime(0, now + 0.65);
      osc.start(now);
      osc.stop(now + 0.7);
    } else if (sound === 'chime') {
      const freqs = [523, 392, 330];
      freqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.connect(g);
        g.connect(ctx.destination);
        osc.frequency.value = freq;
        osc.type = 'sine';
        const t = now + i * 0.3;
        g.gain.setValueAtTime(0.25, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
        osc.start(t);
        osc.stop(t + 0.45);
      });
    } else if (sound === 'alarm') {
      const osc = ctx.createOscillator();
      osc.connect(gain);
      osc.type = 'square';
      gain.gain.value = 0.2;
      for (let i = 0; i < 6; i++) {
        const t = now + i * 0.15;
        osc.frequency.setValueAtTime(i % 2 === 0 ? 600 : 900, t);
      }
      osc.start(now);
      osc.stop(now + 0.9);
    } else if (sound === 'kitchen') {
      const osc = ctx.createOscillator();
      osc.connect(gain);
      osc.frequency.value = 1200;
      osc.type = 'sine';
      for (let i = 0; i < 5; i++) {
        const t = now + i * 0.12;
        gain.gain.setValueAtTime(0.3, t);
        gain.gain.setValueAtTime(0, t + 0.06);
      }
      osc.start(now);
      osc.stop(now + 0.65);
    } else if (sound === 'gentle') {
      const osc = ctx.createOscillator();
      osc.connect(gain);
      osc.frequency.value = 440;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
      osc.start(now);
      osc.stop(now + 1.6);
    }

    setTimeout(() => { try { ctx.close(); } catch { /* */ } }, 2000);
    return ctx;
  } catch {
    return null;
  }
}
