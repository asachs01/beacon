import { AlarmClock, BellOff, Timer as TimerIcon } from 'lucide-react';
import { useTranslation } from '../i18n';
import {
  formatTimerMs,
  remainingOf,
  type CountdownTimer,
} from '../timer/model';
import { useTimers } from '../timer/TimerProvider';

interface ActiveTimerChipProps {
  /** Countdown chip for timers that are still running. Hidden on the Timer view. */
  showRunning: boolean;
  onOpen: () => void;
}

function soonestRunning(timers: CountdownTimer[], now: number): CountdownTimer | null {
  let best: CountdownTimer | null = null;
  let bestRemaining = Infinity;
  for (const timer of timers) {
    if (timer.status !== 'running') continue;
    const remaining = remainingOf(timer, now);
    if (remaining < bestRemaining) {
      best = timer;
      bestRemaining = remaining;
    }
  }
  return best;
}

/**
 * Compact countdown shown on every view except Timer.
 * A finished timer keeps an alarm chip, with Dismiss, on every view including Timer.
 */
export function ActiveTimerChip({ showRunning, onOpen }: ActiveTimerChipProps) {
  const { t } = useTranslation();
  const { timers, now, dismissFinished } = useTimers();
  const finished = timers.filter((timer) => timer.status === 'finished');
  const running = timers.filter((timer) => timer.status === 'running');

  if (finished.length > 0) {
    const label = finished.length === 1
      ? t('timer.chipDoneOne', { name: finished[0].name })
      : t('timer.chipDoneMany', { count: finished.length });
    return (
      <div className="timer-chip-wrap">
        <div className="timer-chip timer-chip--alarm" role="status">
          <button
            type="button"
            className="timer-chip-open"
            onClick={onOpen}
            aria-label={t('timer.chipOpen', { label })}
          >
            <AlarmClock size={16} aria-hidden="true" />
            <span className="timer-chip-text">{label}</span>
          </button>
          <button
            type="button"
            className="timer-chip-dismiss"
            onClick={dismissFinished}
          >
            <BellOff size={16} aria-hidden="true" />
            <span>{t('timer.dismissAlarm')}</span>
          </button>
        </div>
      </div>
    );
  }

  if (!showRunning || running.length === 0) return null;

  const next = soonestRunning(running, now) ?? running[0];
  const time = formatTimerMs(remainingOf(next, now), 'up');
  const primary = running.length === 1
    ? next.name
    : t('timer.chipRunningManyCount', { count: running.length });
  const ariaLabel = running.length === 1
    ? t('timer.chipOpen', { label: `${next.name} ${time}` })
    : t('timer.chipOpenManyRunning', { count: running.length, time });

  return (
    <div className="timer-chip-wrap">
      <button
        type="button"
        className="timer-chip"
        onClick={onOpen}
        aria-label={ariaLabel}
      >
        <TimerIcon size={16} aria-hidden="true" />
        <span className="timer-chip-text">
          <span className="timer-chip-name">{primary}</span>
          <span className="timer-chip-time">{time}</span>
        </span>
      </button>
    </div>
  );
}
