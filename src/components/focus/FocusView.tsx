import { useState, useEffect, useMemo, useRef, useCallback, CSSProperties } from 'react';
import { useTickingNow } from '../../hooks/useLocalCalendarDay';
import { format } from 'date-fns';
import { useFamily } from '../../hooks/useFamily';
import { useChores } from '../../hooks/useChores';
import { useRoutines } from '../../hooks/useRoutines';
import { BeaconSettings } from '../../hooks/useSettings';
import { FocusAgenda } from './FocusAgenda';
import { FocusBoard } from './FocusBoard';
import { FocusBuddy, type BuddyMood } from './FocusBuddy';
import { FocusCelebration } from './FocusCelebration';
import { FocusMakeItMine } from './FocusMakeItMine';
import { KidLighthouse3D } from './KidLighthouse3D';
import { getTimeOfDay, type TimeOfDay } from './period';
import { HiddenCornerGesture, type HiddenCornerGestureHandle } from '../HiddenCornerGesture';
import { kioskHotCorner } from '../../display/hidden-gesture';
import { isNightModeActive } from '../../display/night-mode';
import { GuestBadge } from '../GuestBadge';
import type { CalendarEvent, WeatherData } from '../../types';
import { normalizeKidDisplayStyle } from '../../types/family';
import { useTranslation } from '../../i18n';
import { isTouchDerivedMouseEvent } from '../../display/personal-focus';
import {
  inkOn,
  kidCalendarScope,
  kidMakeItMineEnabled,
  kidNowNextEnabled,
  kidReadAloudEnabled,
  normalizeKidBuddy,
  normalizeKidCelebration,
  normalizeSavingsGoal,
  weatherHint,
  type KidBuddyId,
} from './kid-model';
import { speakAloud, voicesAvailable } from './kid-speech';
import { loadKidDisplayFonts } from './kid-fonts';
import type { KidWeatherHint } from './kid-model';
import { CloudRain, Palette, Shirt, Sun, ThermometerSun } from 'lucide-react';

interface FocusViewProps {
  memberId: string;
  settings: BeaconSettings;
  onExit: () => void;
  /** Opens Beacon Settings in place. Kid Display stays assigned. */
  onOpenSettings?: () => void;
  /** Settings overlay is covering Kid Display. */
  settingsOpen?: boolean;
  /** Family events for the older Kid Display calendar. Read-only. */
  events?: CalendarEvent[];
  weather?: WeatherData | null;
  guestActive?: boolean;
  onEnterGuest?: () => void;
  onExitGuest?: () => void;
  /**
   * Bumped when voice/text assist completes a chore outside this view's
   * useChores() store, so the Kid Display list reloads immediately.
   */
  choresTick?: number;
  /**
   * locked = device Kid Display (?display= / Settings Start).
   * session = temporary personal focus from the shared dashboard (#422).
   */
  variant?: 'locked' | 'session';
  /** Force Older style for adult personal-focus sessions. */
  styleOverride?: 'younger' | 'older';
  /** The voice buttons are on screen, so keep their corner clear. */
  voiceButtons?: boolean;
}

const PERIOD_KEY = {
  morning: 'focus.periodMorning',
  afternoon: 'focus.periodAfternoon',
  evening: 'focus.periodEvening',
} as const;

function demoMoment(): string | null {
  if (import.meta.env.VITE_DEMO !== 'true' || typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('kidMoment');
}

export function FocusView({
  memberId,
  settings,
  onExit,
  onOpenSettings,
  settingsOpen = false,
  events = [],
  weather = null,
  guestActive = false,
  onEnterGuest,
  onExitGuest,
  choresTick = 0,
  variant = 'locked',
  styleOverride,
  voiceButtons = false,
}: FocusViewProps) {
  const { t, dateLocale } = useTranslation();
  const { members, updateMember } = useFamily();
  const routinesApi = useRoutines(memberId);
  const choresApi = useChores();

  const member = members.find((m) => m.id === memberId);
  // Optimistic Make it mine overrides so color/avatar/buddy update before the
  // shared family store finishes writing.
  const [mineDraft, setMineDraft] = useState<{
    color?: string;
    avatar?: string;
    kidBuddy?: KidBuddyId;
  } | null>(null);

  const now = useTickingNow(1000);

  const { refresh: refreshRoutines } = routinesApi;
  const { refresh: refreshChores } = choresApi;
  useEffect(() => {
    const timer = setInterval(() => {
      refreshRoutines();
      refreshChores();
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [refreshRoutines, refreshChores]);

  useEffect(() => {
    if (choresTick <= 0) return;
    void refreshChores();
  }, [choresTick, refreshChores]);

  useEffect(() => {
    setMineDraft(null);
  }, [memberId]);

  useEffect(() => {
    if (!member || !mineDraft) return;
    const caughtUp =
      (mineDraft.color === undefined || mineDraft.color === member.color)
      && (mineDraft.avatar === undefined || mineDraft.avatar === member.avatar)
      && (mineDraft.kidBuddy === undefined || mineDraft.kidBuddy === member.kidBuddy);
    if (caughtUp) setMineDraft(null);
  }, [member, mineDraft]);

  const taps = useRef<number[]>([]);
  const exitGestureRef = useRef<HiddenCornerGestureHandle>(null);
  const handleClockTap = () => {
    const stamp = Date.now();
    taps.current = [...taps.current.filter((prev) => stamp - prev < 3000), stamp];
    if (taps.current.length >= 5) {
      taps.current = [];
      exitGestureRef.current?.request();
    }
  };
  const [parentMenuOpen, setParentMenuOpen] = useState(false);
  const handleExitGranted = useCallback((granted: boolean) => {
    if (!granted || guestActive) return;
    setParentMenuOpen(true);
    exitGestureRef.current?.reset();
  }, [guestActive]);

  const closeParentMenu = useCallback(() => setParentMenuOpen(false), []);

  useEffect(() => {
    if (!parentMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return;
      event.preventDefault();
      setParentMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [parentMenuOpen]);

  const [speechReady, setSpeechReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    voicesAvailable().then((ok) => {
      if (!cancelled) setSpeechReady(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const [earnedCents, setEarnedCents] = useState(0);
  const { getEarningsForPeriod, completions } = choresApi;
  useEffect(() => {
    let cancelled = false;
    getEarningsForPeriod('1970-01-01', '2999-12-31').then((rows) => {
      if (cancelled) return;
      setEarnedCents(rows.find((row) => row.member_id === memberId)?.total_cents ?? 0);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [getEarningsForPeriod, memberId, completions]);

  useEffect(() => {
    loadKidDisplayFonts().catch(() => {});
  }, []);

  const [mood, setMood] = useState<BuddyMood>('idle');
  useEffect(() => {
    const timer = window.setTimeout(() => setMood((current) => (current === 'wave' ? 'idle' : current)), 2500);
    return () => window.clearTimeout(timer);
  }, []);

  const [party, setParty] = useState<string | null>(demoMoment() === 'celebration' ? 'morning' : null);
  const [mineOpen, setMineOpen] = useState(false);
  const dismissParty = useCallback(() => setParty(null), []);

  const memberChores = useMemo(
    () => choresApi.getChoresForMember(memberId),
    [choresApi.getChoresForMember, memberId],
  );
  const completedChoreIds = useMemo(() => {
    const ids = new Set<string>();
    for (const chore of memberChores) {
      if (choresApi.isChoreCompletedToday(chore.id, memberId)) ids.add(chore.id);
    }
    return ids;
  }, [memberChores, choresApi.isChoreCompletedToday, memberId]);

  const chorePeriodCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const chore of memberChores) {
      counts[chore.id] = choresApi.getChorePeriodProgress(chore.id, memberId).count;
    }
    return counts;
  }, [memberChores, choresApi.getChorePeriodProgress, memberId]);

  const session = variant === 'session';
  useEffect(() => {
    if (!session) return undefined;
    const minutes = settings.personalFocusIdleMinutes;
    if (!minutes || minutes <= 0) return undefined;
    let last = Date.now();
    let lastTouchAt = 0;
    const bump = () => { last = Date.now(); };
    const onTouchStart = () => {
      lastTouchAt = Date.now();
      bump();
    };
    const onMouseMove = (event: MouseEvent) => {
      if (isTouchDerivedMouseEvent(event, lastTouchAt)) return;
      bump();
    };
    window.addEventListener('pointerdown', bump, { passive: true });
    window.addEventListener('keydown', bump, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    const timer = window.setInterval(() => {
      if (Date.now() - last >= minutes * 60_000) onExit();
    }, 5_000);
    return () => {
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('mousemove', onMouseMove);
      window.clearInterval(timer);
    };
  }, [session, settings.personalFocusIdleMinutes, onExit]);

  if (!member) return null;

  const displayColor = mineDraft?.color ?? member.color;
  const displayAvatar = mineDraft?.avatar ?? member.avatar;
  const buddy = normalizeKidBuddy(mineDraft?.kidBuddy ?? member.kidBuddy);

  const period = getTimeOfDay(now);
  const older = normalizeKidDisplayStyle(styleOverride ?? member.kidDisplayStyle) === 'older';
  const younger = !older;
  const current = routinesApi.routines.find((routine) => routine.time_of_day === period) ?? null;
  const later = routinesApi.routines.filter((routine) => routine.time_of_day !== period);
  const evening = routinesApi.routines.find((routine) => routine.time_of_day === 'evening');
  const eveningDone = !!evening && evening.tasks.length > 0 && evening.tasks.every((task) => (
    routinesApi.isTaskCompletedToday(evening.id, task.id, memberId)
  ));
  const windDown = (period === 'evening' && eveningDone) || demoMoment() === 'winddown';
  const night = isNightModeActive({
    enabled: settings.nightModeEnabled === true,
    start: settings.nightModeStart || '21:00',
    end: settings.nightModeEnd || '06:30',
    override: settings.nightModeOverride || 'schedule',
  }, now);
  const buddyMood: BuddyMood = windDown ? 'sleep' : mood;
  const hint = weatherHint(weather);
  const goal = normalizeSavingsGoal(member.kidSavingsGoal);
  const readAloud = kidReadAloudEnabled(member) && speechReady;
  const weekStartsOn: 0 | 1 = settings.weekStartsOn === 1 ? 1 : 0;
  const timeFormat = settings.timeFormat === '24h' ? '24h' : '12h';
  const intensity = normalizeKidCelebration(settings.kidCelebration);
  const sounds = settings.kidSounds !== false;
  const ink = inkOn(displayColor || '#22c55e');
  const routineTotal = current?.tasks.length ?? 0;
  const glow = routineTotal > 0
    ? current!.tasks.filter((task) => routinesApi.isTaskCompletedToday(current!.id, task.id, memberId)).length / routineTotal
    : 0.2;
  const calm = windDown && eveningDone;
  const greeting = windDown
    ? t('focus.greetingNight')
    : t(period === 'morning' ? 'focus.greetingMorning' : period === 'afternoon' ? 'focus.greetingAfternoon' : 'focus.greetingEvening');

  const celebrate = (when: TimeOfDay) => {
    const line = t('focus.celebrationRoutine', { period: t(PERIOD_KEY[when]), name: member.name });
    setParty(line);
    if (readAloud) speakAloud(line);
  };

  const showParty = party
    ? (party === 'morning'
      ? t('focus.celebrationRoutine', { period: t('focus.periodMorning'), name: member.name })
      : party)
    : null;

  return (
    <div
      className={[
        'focus-view',
        older ? 'focus-view--older' : 'focus-view--younger',
        period === 'evening' ? 'focus-view--evening' : '',
        voiceButtons ? 'focus-view--voice' : '',
        windDown ? 'focus-view--winddown' : '',
        calm ? 'focus-view--calm' : '',
        night ? 'focus-view--night' : '',
      ].filter(Boolean).join(' ')}
      style={{
        '--focus-accent': displayColor,
        '--focus-ink': ink,
      } as CSSProperties}
    >
      <div
        className="focus-sky"
        style={{ '--glow': glow } as CSSProperties}
      >
        {windDown ? (
          <span className="focus-night-stars" aria-hidden="true">
            <span /><span /><span /><span /><span />
          </span>
        ) : null}
        <header className="focus-header">
          <div className="focus-member">
            <span
              className="focus-avatar"
              style={{ boxShadow: `0 0 0 3px ${displayColor}` }}
            >
              {displayAvatar}
            </span>
            {kidMakeItMineEnabled(member) ? (
              <button type="button" className="focus-mine" aria-label={t('focus.makeItMine')} onClick={() => setMineOpen(true)}>
                <span className="focus-mine-glyph" aria-hidden="true">
                  <Palette size={28} strokeWidth={1.5} />
                </span>
              </button>
            ) : null}
            <div>
              <div className="focus-greeting">{greeting}</div>
              <div className="focus-name">{member.name}</div>
            </div>
            {!windDown ? <FocusBuddy buddy={buddy} mood={buddyMood} size={96} /> : null}
          </div>
          {calm ? <div className="focus-sky-mark" /> : (
            <div className="focus-sky-mark">
              <KidLighthouse3D
                progress={glow}
                variant={windDown ? 'winddown' : 'header'}
                paused={showParty !== null}
              />
            </div>
          )}
          <button type="button" className="focus-clock" onClick={handleClockTap} aria-label={t('focus.clock')}>
            <div className="focus-time">
              {format(now, timeFormat === '24h' ? 'HH:mm' : 'h:mm a', { locale: dateLocale })}
            </div>
            <div className="focus-date">{format(now, 'EEEE, MMMM d', { locale: dateLocale })}</div>
          </button>
        </header>
      </div>

      <main className="focus-body">
        <div className="focus-primary">
          {hint && period !== 'evening' ? <WeatherCard hint={hint} /> : null}
          <FocusBoard
            windDown={windDown}
            calm={calm}
            younger={younger}
            nowNext={kidNowNextEnabled(member)}
            routine={current}
            later={later}
            isTaskCompleted={(taskId) => (
              current ? routinesApi.isTaskCompletedToday(current.id, taskId, memberId) : false
            )}
            onToggleTask={(taskId) => {
              if (current) routinesApi.toggleTask(current, taskId);
            }}
            chores={memberChores}
            completedChoreIds={completedChoreIds}
            periodCounts={chorePeriodCounts}
            onToggleChore={(choreId) => (
              completedChoreIds.has(choreId)
                ? choresApi.uncompleteChore(choreId, memberId)
                : choresApi.completeChore(choreId, memberId, guestActive ? 'guest' : undefined)
            )}
            onUncompleteChore={(choreId) => choresApi.uncompleteChore(choreId, memberId)}
            currencySymbol={settings.currencySymbol || '$'}
            timeFormat={timeFormat}
            sounds={sounds}
            intensity={intensity}
            speechReady={readAloud}
            onSpeak={speakAloud}
            onCheered={() => {
              setMood('cheer');
              window.setTimeout(() => setMood('idle'), 1200);
            }}
            onCelebrate={celebrate}
            earnedCents={older ? earnedCents : 0}
            goalName={older ? goal?.name : undefined}
            goalCents={older ? goal?.amount_cents : undefined}
            goalImage={older ? goal?.image : undefined}
            buddy={buddy}
          />
        </div>
        {older && (
          <FocusAgenda
            member={member}
            events={events}
            now={now}
            weekStartsOn={weekStartsOn}
            timeFormat={timeFormat}
            scope={kidCalendarScope(member)}
          />
        )}
      </main>

      {showParty ? (
        <FocusCelebration
          title={showParty}
          avatar={displayAvatar}
          color={displayColor || '#22c55e'}
          buddy={buddy}
          stars={current?.tasks.length ?? 0}
          intensity={intensity}
          onDismiss={dismissParty}
        />
      ) : null}

      {mineOpen ? (
        <FocusMakeItMine
          color={displayColor}
          avatar={displayAvatar}
          buddy={buddy}
          onChange={(patch: { color?: string; avatar?: string; kidBuddy?: KidBuddyId }) => {
            setMineDraft((prev) => ({ ...(prev ?? {}), ...patch }));
            void updateMember(member.id, patch);
          }}
          onClose={() => setMineOpen(false)}
        />
      ) : null}

      {session && !settingsOpen ? (
        <button
          type="button"
          className="focus-session-back"
          onClick={onExit}
          aria-label={t('focus.backToDashboard')}
        >
          ← {t('focus.backToDashboard')}
        </button>
      ) : null}
      {guestActive && <GuestBadge />}
      {parentMenuOpen ? (
        <div className="kiosk-reveal-backdrop" onClick={closeParentMenu}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="focus-parent-title"
            className="kiosk-reveal-dialog focus-parent-dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="focus-parent-title" className="kiosk-reveal-title">{t('focus.parentTitle')}</h2>
            <p className="kiosk-reveal-copy">
              {session
                ? t('focus.parentBodySession', { name: member.name })
                : t('focus.parentBody', { name: member.name })}
            </p>
            <div className="kiosk-reveal-actions focus-parent-actions">
              <button
                type="button"
                className="settings-btn settings-btn--primary"
                onClick={() => {
                  closeParentMenu();
                  onOpenSettings?.();
                }}
              >
                {t('focus.openSettings')}
              </button>
              {session ? (
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => {
                    closeParentMenu();
                    onExit();
                  }}
                >
                  {t('focus.backToDashboard')}
                </button>
              ) : (
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => {
                    closeParentMenu();
                    onExit();
                  }}
                >
                  {t('focus.exitKidDisplay')}
                </button>
              )}
              <button
                type="button"
                className="settings-btn"
                onClick={closeParentMenu}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {!parentMenuOpen && !settingsOpen ? (
        <HiddenCornerGesture
          ref={exitGestureRef}
          purpose="kid-display"
          memberName={member.name}
          corner={kioskHotCorner(settings.sidebarPosition || 'left')}
          members={members}
          guestPin={settings.guestPin}
          guestActive={guestActive}
          onEnterGuest={onEnterGuest}
          onExitGuest={onExitGuest}
          onGrantedChange={handleExitGranted}
          parentMenu
        />
      ) : null}
    </div>
  );
}

function WeatherIcon({ hint }: { hint: KidWeatherHint }) {
  const props = { size: 32, strokeWidth: 1.5, 'aria-hidden': true as const };
  if (hint === 'rain') return <CloudRain {...props} />;
  if (hint === 'coat') return <Shirt {...props} />;
  // Shorts is a heat cue — ThermometerSun, not the same Sun used for a mild sunny day.
  if (hint === 'shorts') return <ThermometerSun {...props} />;
  return <Sun {...props} />;
}

const WEATHER_TITLE = {
  coat: 'focus.coatDay',
  shorts: 'focus.shortsDay',
  rain: 'focus.rainDay',
  sun: 'focus.sunDay',
} as const;

const WEATHER_COPY = {
  coat: 'focus.coatHint',
  shorts: 'focus.shortsHint',
  rain: 'focus.rainHint',
  sun: 'focus.sunHint',
} as const;

function WeatherCard({ hint }: { hint: KidWeatherHint }) {
  const { t } = useTranslation();
  return (
    <aside className={`focus-weather focus-weather--${hint}`}>
      <WeatherIcon hint={hint} />
      <span className="focus-weather-copy">
        <strong>{t(WEATHER_TITLE[hint])}</strong>
        <span>{t(WEATHER_COPY[hint])}</span>
      </span>
    </aside>
  );
}
