import { useState, useEffect, useRef, useCallback } from 'react';
import { Play, Pause, RotateCcw, Flag, X, Plus, Minus, Volume2, BellOff } from 'lucide-react';
import { useTranslation } from '../i18n';
import {
  ADJUST_MS,
  durationFromParts,
  formatTimerMs,
  MAX_DURATION_MS,
  MAX_TIMERS,
  MIN_DURATION_MS,
  parseTimePart,
  PRESETS,
  remainingOf,
} from '../timer/model';
import { SOUND_OPTIONS, type SoundName } from '../timer/sound';
import { useTimers } from '../timer/TimerProvider';

interface TimerProps {
  compact?: boolean;
}

type TimerMode = 'stopwatch' | 'timers';

function partsFromSeconds(totalSeconds: number): { hours: string; minutes: string; seconds: string } {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { hours: String(hours), minutes: String(minutes), seconds: String(seconds) };
}

export function Timer({ compact = false }: TimerProps) {
  const { t } = useTranslation();
  const {
    timers,
    now,
    sound,
    setSound,
    previewSound,
    startTimer,
    pauseTimer,
    resumeTimer,
    dismissTimer,
    removeTimer,
    adjustTimer,
  } = useTimers();

  const [mode, setMode] = useState<TimerMode>('timers');
  const [newName, setNewName] = useState('');
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('5');
  const [seconds, setSeconds] = useState('0');

  const hoursNum = parseTimePart(hours, 24);
  const minutesNum = parseTimePart(minutes, 59);
  const secondsNum = parseTimePart(seconds, 59);
  const durationMs = hoursNum == null || minutesNum == null || secondsNum == null
    ? null
    : durationFromParts(hoursNum, minutesNum, secondsNum);
  const atCapacity = timers.length >= MAX_TIMERS;
  const canStart = durationMs != null && !atCapacity;
  const activePreset = PRESETS.find((preset) => durationMs === preset.seconds * 1000)?.seconds ?? null;

  const applyPreset = (totalSeconds: number) => {
    const parts = partsFromSeconds(totalSeconds);
    setHours(parts.hours);
    setMinutes(parts.minutes);
    setSeconds(parts.seconds);
  };

  const bump = (field: 'h' | 'm' | 's', delta: number) => {
    const max = field === 'h' ? 24 : 59;
    const currentRaw = field === 'h' ? hours : field === 'm' ? minutes : seconds;
    const current = parseTimePart(currentRaw, max) ?? 0;
    const next = Math.min(max, Math.max(0, current + delta));
    const set = field === 'h' ? setHours : field === 'm' ? setMinutes : setSeconds;
    set(String(next));
  };

  const addTimer = () => {
    if (!canStart || durationMs == null) return;
    const name = newName.trim() || t('timer.defaultName', { n: timers.length + 1 });
    if (startTimer(name, durationMs)) setNewName('');
  };

  // --- Stopwatch (local: it does not ring and does not need to survive a view change) ---
  const [swRunning, setSwRunning] = useState(false);
  const [swElapsed, setSwElapsed] = useState(0);
  const [laps, setLaps] = useState<number[]>([]);
  const swStartRef = useRef<number>(0);
  const swBaseRef = useRef<number>(0);
  const swRafRef = useRef<number>(0);

  const swTick = useCallback(() => {
    const stamp = performance.now();
    setSwElapsed(swBaseRef.current + (stamp - swStartRef.current));
    swRafRef.current = requestAnimationFrame(swTick);
  }, []);

  useEffect(() => {
    if (swRunning) {
      swStartRef.current = performance.now();
      swRafRef.current = requestAnimationFrame(swTick);
    }
    return () => cancelAnimationFrame(swRafRef.current);
  }, [swRunning, swTick]);

  const swStart = useCallback(() => setSwRunning(true), []);
  const swPause = useCallback(() => {
    swBaseRef.current = swElapsed;
    setSwRunning(false);
  }, [swElapsed]);
  const swReset = useCallback(() => {
    cancelAnimationFrame(swRafRef.current);
    setSwRunning(false);
    setSwElapsed(0);
    setLaps([]);
    swBaseRef.current = 0;
  }, []);
  const swLap = useCallback(() => {
    if (swRunning) setLaps((prev) => [...prev, swElapsed]);
  }, [swRunning, swElapsed]);

  return (
    <div className={`timer ${compact ? 'timer--compact' : ''}`}>
      <div className="timer-modes">
        <button
          type="button"
          className={`timer-mode-btn ${mode === 'timers' ? 'timer-mode-btn--active' : ''}`}
          onClick={() => setMode('timers')}
        >
          {t('timer.modeTimers')}
        </button>
        <button
          type="button"
          className={`timer-mode-btn ${mode === 'stopwatch' ? 'timer-mode-btn--active' : ''}`}
          onClick={() => setMode('stopwatch')}
        >
          {t('timer.modeStopwatch')}
        </button>
      </div>

      {mode === 'timers' && (
        <>
          <div className="timer-sound-picker">
            <Volume2 size={14} className="timer-sound-icon" />
            {SOUND_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={`timer-sound-btn ${sound === opt.key ? 'timer-sound-btn--active' : ''}`}
                onClick={() => {
                  setSound(opt.key as SoundName);
                  previewSound(opt.key);
                }}
                title={t('timer.previewSound', { name: t(opt.labelKey) })}
              >
                {t(opt.labelKey)}
              </button>
            ))}
          </div>

          <div className="timer-add-section">
            <input
              type="text"
              className="timer-name-input"
              placeholder={t('timer.namePlaceholder')}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addTimer(); }}
              maxLength={80}
            />
            <div className="timer-presets">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className={`timer-preset ${activePreset === preset.seconds ? 'timer-preset--active' : ''}`}
                  onClick={() => applyPreset(preset.seconds)}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="timer-custom">
              <TimePart
                id="timer-hours"
                label={t('timer.hours')}
                value={hours}
                onChange={setHours}
                onBump={(delta) => bump('h', delta)}
                decreaseDisabled={(hoursNum ?? 0) <= 0}
                increaseDisabled={(hoursNum ?? 0) >= 24}
                invalid={hoursNum == null}
              />
              <TimePart
                id="timer-minutes"
                label={t('timer.minutes')}
                value={minutes}
                onChange={setMinutes}
                onBump={(delta) => bump('m', delta)}
                decreaseDisabled={(minutesNum ?? 0) <= 0}
                increaseDisabled={(minutesNum ?? 0) >= 59}
                invalid={minutesNum == null}
              />
              <TimePart
                id="timer-seconds"
                label={t('timer.seconds')}
                value={seconds}
                onChange={setSeconds}
                onBump={(delta) => bump('s', delta)}
                decreaseDisabled={(secondsNum ?? 0) <= 0}
                increaseDisabled={(secondsNum ?? 0) >= 59}
                invalid={secondsNum == null}
              />
            </div>
            {durationMs == null && (
              <p id="timer-duration-error" className="timer-custom-error" role="alert">
                {t('timer.durationInvalid')}
              </p>
            )}
            {atCapacity && (
              <p className="timer-custom-error">{t('timer.tooMany')}</p>
            )}

            <button
              type="button"
              className="timer-btn timer-btn--play timer-start-btn"
              onClick={addTimer}
              disabled={!canStart}
              aria-label={t('timer.startTimer')}
            >
              <Plus size={compact ? 14 : 16} />
              <span>{t('timer.start')}</span>
            </button>
          </div>

          {timers.length > 0 && (
            <div className="timer-list">
              {timers.map((timerItem) => {
                const remaining = remainingOf(timerItem, now);
                const canSubtract = timerItem.status !== 'finished' && remaining > MIN_DURATION_MS;
                const canAdd = timerItem.status === 'finished' || remaining < MAX_DURATION_MS;
                return (
                  <div
                    key={timerItem.id}
                    className={`timer-card ${timerItem.status === 'finished' ? 'timer-card--finished' : ''}`}
                  >
                    <div className="timer-card-name">{timerItem.name}</div>
                    <div className="timer-card-adjust">
                      <button
                        type="button"
                        className="timer-adjust"
                        onClick={() => adjustTimer(timerItem.id, -ADJUST_MS)}
                        disabled={!canSubtract}
                        aria-label={t('timer.subtractMinute')}
                      >
                        −1m
                      </button>
                      <div className={`timer-card-time ${timerItem.status === 'finished' ? 'timer-display--finished' : ''}`}>
                        {formatTimerMs(remaining, 'up')}
                      </div>
                      <button
                        type="button"
                        className="timer-adjust"
                        onClick={() => adjustTimer(timerItem.id, ADJUST_MS)}
                        disabled={!canAdd}
                        aria-label={t('timer.addMinute')}
                      >
                        +1m
                      </button>
                    </div>
                    <div className="timer-card-controls">
                      {timerItem.status === 'finished' && (
                        <button
                          type="button"
                          className="timer-btn timer-btn--dismiss timer-btn--sm"
                          onClick={() => dismissTimer(timerItem.id)}
                          title={t('timer.dismissAlarm')}
                          aria-label={t('timer.dismissAlarm')}
                        >
                          <BellOff size={14} />
                        </button>
                      )}
                      {timerItem.status !== 'finished' && (
                        timerItem.status === 'running' ? (
                          <button
                            type="button"
                            className="timer-btn timer-btn--pause timer-btn--sm"
                            onClick={() => pauseTimer(timerItem.id)}
                            title={t('timer.pause')}
                            aria-label={t('timer.pause')}
                          >
                            <Pause size={14} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="timer-btn timer-btn--play timer-btn--sm"
                            onClick={() => resumeTimer(timerItem.id)}
                            title={t('timer.resume')}
                            aria-label={t('timer.resume')}
                          >
                            <Play size={14} />
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        className="timer-btn timer-btn--sm"
                        onClick={() => removeTimer(timerItem.id)}
                        title={t('timer.remove')}
                        aria-label={t('timer.remove')}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {mode === 'stopwatch' && (
        <>
          <div className="timer-display">
            {formatTimerMs(swElapsed)}
          </div>

          <div className="timer-controls">
            {!swRunning ? (
              <button
                type="button"
                className="timer-btn timer-btn--play"
                onClick={swStart}
                title={t('timer.start')}
                aria-label={t('timer.start')}
              >
                <Play size={compact ? 16 : 20} />
              </button>
            ) : (
              <button
                type="button"
                className="timer-btn timer-btn--pause"
                onClick={swPause}
                title={t('timer.pause')}
                aria-label={t('timer.pause')}
              >
                <Pause size={compact ? 16 : 20} />
              </button>
            )}

            {swRunning && (
              <button
                type="button"
                className="timer-btn"
                onClick={swLap}
                title={t('timer.lap')}
                aria-label={t('timer.lap')}
              >
                <Flag size={compact ? 16 : 20} />
              </button>
            )}

            {swElapsed > 0 && (
              <button
                type="button"
                className="timer-btn"
                onClick={swReset}
                title={t('timer.reset')}
                aria-label={t('timer.reset')}
              >
                <RotateCcw size={compact ? 16 : 20} />
              </button>
            )}
          </div>

          {!compact && laps.length > 0 && (
            <div className="timer-laps">
              {laps.map((lap, i) => (
                <div key={i} className="timer-lap">
                  <span className="timer-lap-label">{t('timer.lapN', { n: i + 1 })}</span>
                  <span className="timer-lap-time">{formatTimerMs(lap)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function TimePart({
  id,
  label,
  value,
  onChange,
  onBump,
  decreaseDisabled,
  increaseDisabled,
  invalid,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBump: (delta: number) => void;
  decreaseDisabled: boolean;
  increaseDisabled: boolean;
  invalid: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="timer-custom-field">
      <label htmlFor={id} className="timer-custom-label">{label}</label>
      <div className="timer-custom-stepper">
        <button
          type="button"
          className="timer-custom-step"
          onClick={() => onBump(-1)}
          disabled={decreaseDisabled}
          aria-label={t('timer.stepDown', { unit: label })}
        >
          <Minus size={16} />
        </button>
        <input
          id={id}
          className="timer-custom-input"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          maxLength={2}
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? 'timer-duration-error' : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="timer-custom-step"
          onClick={() => onBump(1)}
          disabled={increaseDisabled}
          aria-label={t('timer.stepUp', { unit: label })}
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  );
}
