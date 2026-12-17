import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { releaseNightWake, requestNightWake } from '../display/night-wake';
import {
  adjustCountdown,
  createCountdown,
  dismissCountdown,
  loadTimers,
  MAX_TIMERS,
  pauseCountdown,
  reconcileTimers,
  resumeCountdown,
  saveTimers,
  type CountdownTimer,
} from './model';
import {
  ALARM_REPEAT_MS,
  getStoredSound,
  playSoundOnce,
  storeSound,
  type SoundName,
} from './sound';

export interface TimerStore {
  timers: CountdownTimer[];
  now: number;
  sound: SoundName;
  setSound: (sound: SoundName) => void;
  previewSound: (sound: SoundName) => void;
  startTimer: (name: string, durationMs: number) => boolean;
  pauseTimer: (id: string) => void;
  resumeTimer: (id: string) => void;
  dismissTimer: (id: string) => void;
  dismissFinished: () => void;
  removeTimer: (id: string) => void;
  adjustTimer: (id: string, deltaMs: number) => void;
}

const TimerContext = createContext<TimerStore | null>(null);

function storageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function mapOne(
  timers: CountdownTimer[],
  id: string,
  update: (timer: CountdownTimer) => CountdownTimer,
): CountdownTimer[] {
  let changed = false;
  const next = timers.map((timer) => {
    if (timer.id !== id) return timer;
    const updated = update(timer);
    if (updated !== timer) changed = true;
    return updated;
  });
  return changed ? next : timers;
}

/**
 * App-level countdown store. Mount it above the view switch so leaving
 * Timer does not throw the timers away. Alarms ring from here, on any view.
 */
export function TimerProvider({ children }: { children: ReactNode }) {
  const [timers, setTimers] = useState<CountdownTimer[]>(() => loadTimers(storageOrNull(), Date.now()));
  const [now, setNow] = useState(() => Date.now());
  const [sound, setSoundState] = useState<SoundName>(getStoredSound);
  const timersRef = useRef(timers);
  timersRef.current = timers;
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const alarmRef = useRef<number | null>(null);
  const wakeIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    saveTimers(storageOrNull(), timers);
  }, [timers]);

  const finishedKey = timers
    .filter((timer) => timer.status === 'finished')
    .map((timer) => timer.id)
    .join('\0');

  useEffect(() => {
    const ids = finishedKey ? finishedKey.split('\0') : [];
    const current = new Set(ids);

    for (const id of current) {
      if (wakeIds.current.has(id)) continue;
      wakeIds.current.add(id);
      requestNightWake(`timer:${id}`);
    }
    for (const id of wakeIds.current) {
      if (current.has(id)) continue;
      wakeIds.current.delete(id);
      releaseNightWake(`timer:${id}`);
    }

    if (current.size > 0 && alarmRef.current == null) {
      playSoundOnce(soundRef.current);
      alarmRef.current = window.setInterval(() => {
        playSoundOnce(soundRef.current);
      }, ALARM_REPEAT_MS);
    } else if (current.size === 0 && alarmRef.current != null) {
      window.clearInterval(alarmRef.current);
      alarmRef.current = null;
    }
  }, [finishedKey]);

  useEffect(() => {
    return () => {
      if (alarmRef.current != null) {
        window.clearInterval(alarmRef.current);
        alarmRef.current = null;
      }
      for (const id of wakeIds.current) releaseNightWake(`timer:${id}`);
      wakeIds.current.clear();
    };
  }, []);

  useEffect(() => {
    const running = timers.filter((timer) => timer.status === 'running' && timer.endsAt != null);
    if (running.length === 0) return;

    const tick = () => {
      const nextNow = Date.now();
      setNow(nextNow);
      setTimers((prev) => reconcileTimers(prev, nextNow));
    };

    const interval = window.setInterval(tick, 250);
    const soonest = Math.min(...running.map((timer) => timer.endsAt as number));
    const timeout = window.setTimeout(tick, Math.max(0, soonest - Date.now()));
    const onWake = () => tick();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);

    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [timers]);

  const setSound = useCallback((next: SoundName) => {
    setSoundState(next);
    storeSound(next);
  }, []);

  const previewSound = useCallback((next: SoundName) => {
    playSoundOnce(next);
  }, []);

  const startTimer = useCallback((name: string, durationMs: number) => {
    const startedAt = Date.now();
    const created = createCountdown(name, durationMs, startedAt);
    if (!created) return false;
    // React 19 runs setState updaters asynchronously, so the accept/reject
    // decision has to be made from the latest committed list, not inside
    // the updater. The updater keeps the same guard in case the ref is stale.
    if (timersRef.current.length >= MAX_TIMERS) return false;
    if (timersRef.current.some((timer) => timer.id === created.id)) return false;
    setNow(startedAt);
    setTimers((prev) => {
      if (prev.length >= MAX_TIMERS) return prev;
      if (prev.some((timer) => timer.id === created.id)) return prev;
      return [...prev, created];
    });
    timersRef.current = [...timersRef.current, created];
    return true;
  }, []);

  const pauseTimer = useCallback((id: string) => {
    const at = Date.now();
    setNow(at);
    setTimers((prev) => mapOne(prev, id, (timer) => pauseCountdown(timer, at)));
  }, []);

  const resumeTimer = useCallback((id: string) => {
    const at = Date.now();
    setNow(at);
    setTimers((prev) => mapOne(prev, id, (timer) => resumeCountdown(timer, at)));
  }, []);

  const dismissTimer = useCallback((id: string) => {
    setTimers((prev) => mapOne(prev, id, dismissCountdown));
  }, []);

  const dismissFinished = useCallback(() => {
    setTimers((prev) => {
      let changed = false;
      const next = prev.map((timer) => {
        const updated = dismissCountdown(timer);
        if (updated !== timer) changed = true;
        return updated;
      });
      return changed ? next : prev;
    });
  }, []);

  const removeTimer = useCallback((id: string) => {
    setTimers((prev) => {
      if (!prev.some((timer) => timer.id === id)) return prev;
      return prev.filter((timer) => timer.id !== id);
    });
  }, []);

  const adjustTimer = useCallback((id: string, deltaMs: number) => {
    const at = Date.now();
    setNow(at);
    setTimers((prev) => mapOne(prev, id, (timer) => adjustCountdown(timer, deltaMs, at)));
  }, []);

  const value = useMemo<TimerStore>(() => ({
    timers,
    now,
    sound,
    setSound,
    previewSound,
    startTimer,
    pauseTimer,
    resumeTimer,
    dismissTimer,
    dismissFinished,
    removeTimer,
    adjustTimer,
  }), [
    timers,
    now,
    sound,
    setSound,
    previewSound,
    startTimer,
    pauseTimer,
    resumeTimer,
    dismissTimer,
    dismissFinished,
    removeTimer,
    adjustTimer,
  ]);

  return <TimerContext.Provider value={value}>{children}</TimerContext.Provider>;
}

export function useTimers(): TimerStore {
  const store = useContext(TimerContext);
  if (!store) throw new Error('useTimers must be used within TimerProvider');
  return store;
}
