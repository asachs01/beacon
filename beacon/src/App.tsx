import { useState, useEffect, useCallback, useMemo, useRef, type CSSProperties } from 'react';
import { startOfWeek, addDays, format } from 'date-fns';
import { useFollowToday, useLocalCalendarDay } from './hooks/useLocalCalendarDay';
import { useHomeAssistant } from './hooks/useHomeAssistant';
import { useCalendarEvents, CalendarNotSupportedError } from './hooks/useCalendarEvents';
import { useEnsureEventRange } from './hooks/useEnsureEventRange';
import { rangesForView } from './utils/event-fetch-range';
import { useFamily } from './hooks/useFamily';
import { useWeather } from './hooks/useWeather';
import { photoWeatherText } from './types/weather-icons';
import { useChores } from './hooks/useChores';
import { useChorePrivileges } from './hooks/useChorePrivileges';
import { Clock } from './components/Clock';
import { WeekCalendar } from './components/WeekCalendar';
import { MonthCalendar } from './components/MonthCalendar';
import { DashboardView } from './components/DashboardView';
import { EventModal, EventFormData } from './components/EventModal';
import { RecurrenceScopeDialog } from './components/RecurrenceScopeDialog';
import { FamilyFilter } from './components/FamilyFilter';
import { IntercomCall } from './components/IntercomCall';
import { SettingsView } from './components/SettingsView';
import { readStoredCalendarLayout, useSettings } from './hooks/useSettings';
import { hiddenCalendarIdsForView, useCalendarViewFilter } from './hooks/useCalendarViewFilter';
import { useAppliedFonts } from './hooks/useAppliedFonts';
import { ChoresView } from './components/ChoresView';
import { Leaderboard } from './components/Leaderboard';
import { Sidebar, SidebarView } from './components/Sidebar';
import { MusicView } from './components/MusicView';
import { PhotoFrame } from './components/PhotoFrame';
import { PersistentNowPlaying } from './components/NowPlayingBar';
import { musicFeatureEnabled } from './display/now-playing';
import { useMusic } from './hooks/useMusic';
import { useNotifications } from './hooks/useNotifications';
import { DisplayScreenSaver } from './components/ScreenSaver';
import { BackgroundImage } from './components/BackgroundImage';
import { backgroundScrimOpacity } from './display/background-image';
import { NightMode } from './components/NightMode';
import { GroceryView } from './components/GroceryView';
import { MealsView } from './components/MealsView';
import { OmniAdd } from './components/OmniAdd';
import { VoiceAssist } from './components/VoiceAssist';
import { voiceAssistVisible } from './voice/assist';
import { MagicImportModal } from './components/MagicImportModal';
import { CalendarSidebar } from './components/CalendarSidebar';
import { CalendarUnreachableNote } from './components/CalendarUnreachableNote';
import { Timer } from './components/Timer';
import { ActiveTimerChip } from './components/ActiveTimerChip';
import { TimerProvider } from './timer/TimerProvider';
import { WeatherView } from './components/WeatherView';
import { useIngressDetect } from './hooks/useIngressDetect';
import { useHaAuth } from './hooks/useHaAuth';
import { useTheme } from './hooks/useTheme';
import { NIGHT_THEME_ID } from './display/night-mode';
import { useNightScheduleActive } from './display/use-night-schedule';
import { useLocalCalendar } from './hooks/useLocalCalendar';
import { useDashboardTasks } from './hooks/useDashboardTasks';
import OnboardingView from './components/OnboardingView';
import { FocusView } from './components/focus/FocusView';
import { FocusMissingMember } from './components/focus/FocusMissingMember';
import { FocusSettingsOverlay } from './components/focus/FocusSettingsOverlay';
import { getFocusMemberId, clearFocusMode, setDeviceFocusMember } from './focus';
import { CalendarEvent, resolveCalendarColor, normalizeCalendarLayout, type CalendarLayout } from './types';
import { buildMonthGrid } from './utils/month-grid';
import { getConfig, patchConfig } from './config';
import { loadProtectedRuntimeConfig } from './api/runtime-config';
import { I18nContext, createI18n } from './i18n';
import { HiddenCornerGesture, type HiddenCornerGestureHandle } from './components/HiddenCornerGesture';
import { GuestBadge } from './components/GuestBadge';
import { kioskHotCorner, kioskNavVisible, shouldOfferKioskGesture } from './display/hidden-gesture';
import { filterCalendarsForGuest, filterEventsForGuest, guestCanSee, guestMayMutateEvent, guestPinConfigured } from './display/guest-mode';
import { checklistCompletedIds, checklistGuestCheckedIds, planChecklistToggle } from './display/checklist-completion';
import { planPersonalFocusOpen } from './display/personal-focus';
import { ToastHost } from './components/ToastHost';
import { useGuestMode } from './hooks/useGuestMode';
import { attachDirectHaClient } from './api/home-sensor-stream';
import { attachPhotoClient } from './api/photos';
import { DEMO_CALENDARS } from './demo/fixtures';
import { getDemoEvents } from './demo/shift';
import { demoInitialView } from './demo/location';
import { enterDemoMode, exitDemoMode, isDemoMode } from './demo/mode';
import { enterOnDeviceMode, exitOnDeviceMode, isOnDeviceMode } from './on-device/mode';
import { seedOnDeviceDefaults } from './on-device/seed';
import {
  onDeviceHiddenTabs,
  showConnectingIndicator,
  showConnectionBanners,
  showHaSurfaces,
} from './on-device/gating';
import { useIcsFeeds } from './hooks/useIcsFeeds';
import { useDeviceCalendars } from './hooks/useDeviceCalendars';
import { useDirectCalendars } from './hooks/useDirectCalendars';
import { isDirectCalendarEvent, isDirectCalendarId } from './calendar-sources/direct/ids';
import type { EventMutationOptions, RecurrenceEditScope } from './calendar-sources/types';
import { isDeviceCalendarEvent, isDeviceCalendarId } from './calendar-sources/types';
import {
  assertCanRelocateEvent,
  assertWritableCalendarTarget,
  calendarsSelectableInEventModal,
  relocateEventAcrossCalendars,
} from './calendar-sources/event-relocate';
import {
  canOfferSeriesAllScope,
  occurrenceTimesChanged,
} from './calendar-sources/device/series-all';
import { normalizeNavigateView } from './voice/assist';
import { isNative } from './native';
import { PairDeviceScreen } from './components/PairDeviceScreen';
import { SetupChecklist } from './components/SetupChecklist';
import { useDevicePairing } from './hooks/useDevicePairing';
import { useSetupChecklist } from './hooks/useSetupChecklist';
import { haSetupStepsUnavailable } from './display/setup-checklist';
import { isRemoteUiPreferenceOff, setRemoteUiPreference, useRemoteUiGate } from './hooks/useRemoteUiGate';
import { REMOTE_UI_ENABLED, remoteUiSchemeAllowed } from './native/remote-ui';
import { RemoteUiConnecting, RemoteUiFallback } from './components/RemoteUiFallback';
import { clearAddonConnection, getAddonBaseUrl, saveAddonConnection } from './api/addon-connection';
import { clearDeviceSession } from './api/device-session';
import { removeSecureItem, setSecureItem, StorageKeys } from './api/secure-storage';
import { familyPinConfigured } from './display/hidden-gesture';
import type { SettingsSection } from './components/SettingsView';

function bootLocale(): string {
  try {
    const raw = localStorage.getItem('beacon-settings');
    if (!raw) return 'en-US';
    const parsed = JSON.parse(raw) as { locale?: unknown };
    return typeof parsed.locale === 'string' && parsed.locale ? parsed.locale : 'en-US';
  } catch {
    return 'en-US';
  }
}

/** Drop the stored connection and return to the onboarding choice. */
async function switchConnectionMode(): Promise<void> {
  exitDemoMode();
  exitOnDeviceMode();
  await clearAddonConnection();
  await clearDeviceSession();
  await Promise.all([
    removeSecureItem(StorageKeys.ONBOARDED),
    removeSecureItem(StorageKeys.HA_URL),
    removeSecureItem(StorageKeys.HA_TOKEN),
    removeSecureItem(StorageKeys.HA_REFRESH_TOKEN),
  ]);
  window.location.reload();
}

/**
 * App Review / try-before-pairing path: clear any server connection, seed
 * fictional family data, and reload into the dashboard without a server.
 */
async function startDemoMode(): Promise<void> {
  exitOnDeviceMode();
  await clearAddonConnection();
  await clearDeviceSession();
  await Promise.all([
    removeSecureItem(StorageKeys.ONBOARDED),
    removeSecureItem(StorageKeys.HA_URL),
    removeSecureItem(StorageKeys.HA_TOKEN),
    removeSecureItem(StorageKeys.HA_REFRESH_TOKEN),
  ]);
  enterDemoMode();
  window.location.reload();
}

/**
 * On-device standalone mode: no Beacon server and no Home Assistant.
 * Seeds Grocery + To-Do lists and skips pairing.
 */
async function startOnDeviceMode(): Promise<void> {
  exitDemoMode();
  await clearAddonConnection();
  await clearDeviceSession();
  await Promise.all([
    removeSecureItem(StorageKeys.HA_URL),
    removeSecureItem(StorageKeys.HA_TOKEN),
    removeSecureItem(StorageKeys.HA_REFRESH_TOKEN),
  ]);
  enterOnDeviceMode();
  await seedOnDeviceDefaults();
  await setSecureItem(StorageKeys.ONBOARDED, 'true');
  window.location.reload();
}

function BootScreen() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: 'var(--bg-primary)' }}>
      <div style={{ textAlign: 'center', color: 'var(--text-muted)' }}>Loading...</div>
    </div>
  );
}

/**
 * The public script only has the pairing-screen chrome. Weather, photos,
 * the screen saver, and the Home Assistant URL are merged from the protected
 * endpoint once this browser is paired, on ingress, or when the native shell
 * falls through to ready — and before the dashboard reads them.
 */
export function App() {
  const demoMode = isDemoMode();
  const onDeviceMode = isOnDeviceMode();
  const skipPairing = demoMode || onDeviceMode;
  const pairing = useDevicePairing(!skipPairing);

  if (!skipPairing && pairing.status === 'checking') {
    return <BootScreen />;
  }

  if (pairing.status === 'required') {
    return (
      <I18nContext.Provider value={createI18n(bootLocale())}>
        <PairDeviceScreen
          onPaired={pairing.markReady}
          onSwitchMode={getAddonBaseUrl() ? switchConnectionMode : undefined}
          onTryDemo={() => { void startDemoMode(); }}
          onUseOnDevice={() => { void startOnDeviceMode(); }}
        />
      </I18nContext.Provider>
    );
  }

  return <PairedApp demoMode={demoMode} onDeviceMode={onDeviceMode} />;
}

/**
 * Pairing succeeded (or this build has no pairing endpoint). A native shell
 * that is paired to Beacon may leave the bundled UI for the server's UI.
 * The bundled copy stays mounted when that navigation is off or fails.
 */
function PairedApp({ demoMode, onDeviceMode }: { demoMode: boolean; onDeviceMode: boolean }) {
  const gate = useRemoteUiGate();
  const skipRemote = demoMode || onDeviceMode;
  const [runtimeReady, setRuntimeReady] = useState(skipRemote);

  useEffect(() => {
    if (skipRemote || gate.phase !== 'bundled') return;
    let cancelled = false;
    setRuntimeReady(false);
    loadProtectedRuntimeConfig().finally(() => {
      if (!cancelled) setRuntimeReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [skipRemote, gate.phase]);

  if (!skipRemote && (gate.phase === 'checking' || gate.phase === 'opening')) {
    return (
      <I18nContext.Provider value={createI18n(bootLocale())}>
        <RemoteUiConnecting />
      </I18nContext.Provider>
    );
  }

  if (!skipRemote && gate.phase === 'fallback') {
    return (
      <I18nContext.Provider value={createI18n(bootLocale())}>
        <RemoteUiFallback
          reason={gate.reason}
          onRetry={gate.retry}
          onUseBundled={gate.useBundled}
          onServerSettings={getAddonBaseUrl() ? switchConnectionMode : undefined}
        />
      </I18nContext.Provider>
    );
  }

  if (!skipRemote && !runtimeReady) return <BootScreen />;

  return <BeaconApp usingBundledThisLaunch={gate.bypassed} />;
}

function BeaconApp({ usingBundledThisLaunch }: { usingBundledThisLaunch: boolean }) {
  const [remoteOn, setRemoteOn] = useState(() => !isRemoteUiPreferenceOff());
  const remoteUi = isNative() && getAddonBaseUrl() ? {
    enabled: REMOTE_UI_ENABLED && remoteOn,
    paused: !REMOTE_UI_ENABLED,
    usingBundledThisLaunch,
    insecurePairing: !remoteUiSchemeAllowed(getAddonBaseUrl()),
    onChange: (enabled: boolean) => {
      if (!REMOTE_UI_ENABLED) return;
      setRemoteOn(enabled);
      void setRemoteUiPreference(enabled);
    },
  } : undefined;
  const auth = useHaAuth();
  const { client, connected, haStatus } = useHomeAssistant();
  const { isIngress, compact } = useIngressDetect();
  const {
    settings,
    loaded: settingsLoaded,
    updateSettings,
    resetSettings,
    exportSettings,
    importSettings,
    clearLocalStorage,
  } = useSettings();
  const fontStatus = useAppliedFonts(settings.headingFont, settings.bodyFont);
  const guest = useGuestMode(settings.guestTimeoutHours, settings.guestPin);

  useEffect(() => {
    attachDirectHaClient(client());
    attachPhotoClient(client());
    return () => {
      attachDirectHaClient(null);
      attachPhotoClient(null);
    };
  }, [client, connected]);

  const i18n = useMemo(() => createI18n(settings.locale), [settings.locale]);
  const { t } = i18n;

  const {
    members,
    loaded: familyLoaded,
    addMember,
    updateMember,
    removeMember,
  } = useFamily();

  const [settingsFocusSection, setSettingsFocusSection] = useState<SettingsSection | null>(null);

  const {
    calendars: haCalendars,
    events: haEvents,
    loadedRanges,
    unreachable: calendarHaUnreachable,
    fetchCalendars,
    fetchEvents,
    createEvent: createHaEvent,
    updateEvent: updateHaEvent,
    deleteEvent: deleteHaEvent,
  } = useCalendarEvents(connected, {
    calendarColors: settings.calendarColors,
    members,
  }, client);

  const localCal = useLocalCalendar();
  const demoMode = isDemoMode();
  const onDeviceMode = isOnDeviceMode();
  const ics = useIcsFeeds(onDeviceMode);
  const deviceCals = useDeviceCalendars(onDeviceMode && isNative());
  const directCals = useDirectCalendars(onDeviceMode && isNative());
  const haUi = showHaSurfaces(onDeviceMode, demoMode);
  const connectionBanners = showConnectionBanners(onDeviceMode, demoMode);
  const connectingIndicator = showConnectingIndicator(connected, connectionBanners, haStatus);

  // Resolve the local calendar's color the same way everywhere (user override or indigo default).
  const localCalendarColor = resolveCalendarColor(localCal.calendar.id, 0, {
    calendarColors: settings.calendarColors,
    defaultColor: localCal.calendar.color,
  });

  // Merge HA + local (+ ICS + device calendars in on-device mode) calendars and events.
  // The screenshot build substitutes the fictional Rivera calendars.
  const calendars = useMemo(
    () => (demoMode
      ? DEMO_CALENDARS
      : [
          { ...localCal.calendar, color: localCalendarColor, sourceKind: 'local' as const, readOnly: false },
          ...(onDeviceMode ? [...deviceCals.calendars, ...directCals.calendars, ...ics.calendars] : haCalendars),
        ]),
    [demoMode, onDeviceMode, localCal.calendar, localCalendarColor, haCalendars, ics.calendars, deviceCals.calendars, directCals.calendars],
  );
  const events = useMemo(
    () => (demoMode
      ? getDemoEvents()
      : [
          ...localCal.events.map((ev) => ({ ...ev, color: localCalendarColor, sourceKind: 'local' as const })),
          ...(onDeviceMode ? [...deviceCals.events, ...directCals.events, ...ics.events] : haEvents),
        ].sort((a, b) => a.start.localeCompare(b.start))),
    [demoMode, onDeviceMode, localCal.events, localCalendarColor, haEvents, ics.events, deviceCals.events, directCals.events],
  );
  const effectiveHiddenTabs = useMemo(
    () => onDeviceHiddenTabs(onDeviceMode, settings.hiddenTabs),
    [onDeviceMode, settings.hiddenTabs],
  );
  const screenEvents = useMemo(
    () => filterEventsForGuest(events, guest.active, settings.guestHiddenCalendars),
    [events, guest.active, settings.guestHiddenCalendars],
  );
  const screenCalendars = useMemo(
    () => filterCalendarsForGuest(calendars, guest.active, settings.guestHiddenCalendars),
    [calendars, guest.active, settings.guestHiddenCalendars],
  );

  // Route create/update/delete to local, device OS, or HA based on calendar ID.
  // ICS feed events are read-only in on-device mode.
  const createEvent = useCallback(async (calendarId: string, eventData: Parameters<typeof createHaEvent>[1]) => {
    if (!guestMayMutateEvent(guest.active, 'create')) return;
    if (calendarId === localCal.calendar.id) {
      localCal.createEvent(eventData);
    } else if (isDeviceCalendarId(calendarId)) {
      await deviceCals.createEvent(calendarId, eventData);
    } else if (isDirectCalendarId(calendarId)) {
      await directCals.createEvent(calendarId, eventData);
    } else if (!onDeviceMode) {
      await createHaEvent(calendarId, eventData);
    }
  }, [localCal, createHaEvent, guest.active, onDeviceMode, deviceCals, directCals]);

  const updateEvent = useCallback(async (
    calendarId: string,
    uid: string,
    eventData: Parameters<typeof updateHaEvent>[2],
    options?: EventMutationOptions,
  ) => {
    if (!guestMayMutateEvent(guest.active, 'edit')) return;
    if (calendarId === localCal.calendar.id) {
      localCal.updateEvent(uid, eventData);
    } else if (isDeviceCalendarId(calendarId)) {
      await deviceCals.updateEvent(calendarId, uid, eventData, options);
    } else if (isDirectCalendarId(calendarId)) {
      await directCals.updateEvent(calendarId, uid, eventData, options);
    } else if (!onDeviceMode) {
      await updateHaEvent(calendarId, uid, eventData);
    }
  }, [localCal, updateHaEvent, guest.active, onDeviceMode, deviceCals, directCals]);

  const deleteEvent = useCallback(async (
    calendarId: string,
    uid: string,
    options?: EventMutationOptions,
  ) => {
    if (!guestMayMutateEvent(guest.active, 'delete')) return;
    if (calendarId === localCal.calendar.id) {
      localCal.deleteEvent(uid);
    } else if (isDeviceCalendarId(calendarId)) {
      await deviceCals.deleteEvent(calendarId, uid, options);
    } else if (isDirectCalendarId(calendarId)) {
      await directCals.deleteEvent(calendarId, uid, options);
    } else if (!onDeviceMode) {
      await deleteHaEvent(calendarId, uid);
    }
  }, [localCal, deleteHaEvent, guest.active, onDeviceMode, deviceCals, directCals]);

  const { weather, error: weatherError } = useWeather(client);
  const weatherText = weatherError ? undefined : photoWeatherText(weather, t);
  const music = useMusic(client, connected, settings.musicDefaultPlayer);
  const musicOn = haUi && musicFeatureEnabled(effectiveHiddenTabs);
  const {
    chores,
    chartChores,
    completions,
    loaded: choresLoaded,
    completeChore,
    uncompleteChore,
    refresh: refreshChores,
  } = useChores();

  useChorePrivileges(members, chores, familyLoaded && choresLoaded);

  const dashboardTasks = useDashboardTasks(connected, settings.groceryListIds);

  // Apply theme at App level so it stays active regardless of which view is shown.
  // Night mode forces the dark theme without rewriting the saved theme id.
  const nightSchedule = useMemo(() => ({
    enabled: settings.nightModeEnabled,
    start: settings.nightModeStart,
    end: settings.nightModeEnd,
    override: settings.nightModeOverride,
  }), [
    settings.nightModeEnabled,
    settings.nightModeStart,
    settings.nightModeEnd,
    settings.nightModeOverride,
  ]);
  const nightActive = useNightScheduleActive(nightSchedule, settingsLoaded);
  const { setTheme } = useTheme({ forceId: nightActive ? NIGHT_THEME_ID : null });
  useEffect(() => {
    setTheme(settings.themeId);
  }, [settings.themeId, setTheme]);

  // Pill taps toggle this view filter. It persists like the dashboard's
  // saved views and is not settings.permanentlyHiddenCalendars. That list
  // stays a Settings-only choice: it removes the pill and hides the
  // calendar on the dashboard as well as the calendar view. The first load
  // moves ids that were already in the list into this filter.
  const { hiddenCalendars, toggleCalendar: handleToggleCalendar } = useCalendarViewFilter(settingsLoaded);
  const permanentlyHidden = useMemo(
    () => new Set(settings.permanentlyHiddenCalendars),
    [settings.permanentlyHiddenCalendars],
  );
  const calendarsHiddenInView = useMemo(
    () => hiddenCalendarIdsForView(hiddenCalendars, settings.permanentlyHiddenCalendars),
    [hiddenCalendars, settings.permanentlyHiddenCalendars],
  );

  const dashboardEvents = useMemo(
    () => screenEvents.filter((event) => !permanentlyHidden.has(event.calendarId)),
    [screenEvents, permanentlyHidden],
  );
  const calendarEvents = useMemo(
    () => screenEvents.filter((event) => !calendarsHiddenInView.has(event.calendarId)),
    [screenEvents, calendarsHiddenInView],
  );
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [recurrenceScopePrompt, setRecurrenceScopePrompt] = useState<null | {
    mode: 'edit' | 'delete';
    calendarId: string;
    eventId: string;
    eventData?: Parameters<typeof createHaEvent>[1];
    instanceStartMs?: number;
    seriesMasterId?: string;
    seriesStartMs?: number;
    allowAll: boolean;
  }>(null);
  const [recurrenceScopeError, setRecurrenceScopeError] = useState<string | null>(null);
  const [recurrenceScopeBusy, setRecurrenceScopeBusy] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [prefillDate, setPrefillDate] = useState<string | null>(null);
  const [prefillTime, setPrefillTime] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<SidebarView>(() =>
    demoInitialView((settings.defaultView as SidebarView) || 'dashboard')
  );

  const noHaSetupSteps = haSetupStepsUnavailable(onDeviceMode, haStatus);
  const setupChecklist = useSetupChecklist({
    loaded: familyLoaded && settingsLoaded,
    memberCount: members.length,
    haCalendarCount: haCalendars.length,
    weatherEntity: settings.weatherEntity,
    weatherConnected: weather !== null,
    hasFamilyPin: familyPinConfigured(members),
    demoMode,
    guestActive: guest.active,
    onDeviceMode: noHaSetupSteps,
  });

  const openSettingsSection = useCallback((section: SettingsSection) => {
    setSettingsFocusSection(section);
    setActiveView('settings');
  }, []);

  // Kid Display (focus) mode — URL param wins, then device-local storage
  const [focusMemberId, setFocusMemberId] = useState<string | null>(() => getFocusMemberId());
  /** Temporary personal focus from the shared dashboard (#422). Not persisted. */
  const [sessionFocusMemberId, setSessionFocusMemberId] = useState<string | null>(null);
  /** PIN gate when personal focus would skip an existing Kid Display lock. */
  const [personalFocusUnlock, setPersonalFocusUnlock] = useState<{
    memberId: string;
    lockedMemberId: string;
  } | null>(null);
  const [focusSettingsOpen, setFocusSettingsOpen] = useState(false);
  const [focusChoresTick, setFocusChoresTick] = useState(0);
  const [intercomActive, setIntercomActive] = useState(false);
  const onIntercomActivity = useCallback((active: boolean) => {
    setIntercomActive(active);
  }, []);
  const lockedFocusMember = focusMemberId ? members.find((m) => m.id === focusMemberId) : undefined;
  const sessionFocusMember = !lockedFocusMember && sessionFocusMemberId
    ? members.find((m) => m.id === sessionFocusMemberId)
    : undefined;
  const focusMember = lockedFocusMember ?? sessionFocusMember;
  const focusVariant = lockedFocusMember ? 'locked' as const : 'session' as const;

  // Escape hatch: if a display is assigned to a member but the family list
  // stays empty (fresh device, stale assignment), stop waiting after 10s and
  // fall through to the invalid-member banner instead of loading forever.
  const [focusLoadTimedOut, setFocusLoadTimedOut] = useState(false);
  useEffect(() => {
    if (!focusMemberId || members.length > 0) {
      setFocusLoadTimedOut(false);
      return;
    }
    const t = setTimeout(() => setFocusLoadTimedOut(true), 10_000);
    return () => clearTimeout(t);
  }, [focusMemberId, members.length]);

  const focusInvalid = !!focusMemberId && !focusMember && (members.length > 0 || focusLoadTimedOut);
  const [kioskNavRevealed, setKioskNavRevealed] = useState(false);

  const handleExitFocus = useCallback(() => {
    clearFocusMode();
    setFocusMemberId(null);
    setSessionFocusMemberId(null);
    setFocusSettingsOpen(false);
  }, []);

  const handleExitSessionFocus = useCallback(() => {
    setSessionFocusMemberId(null);
    setFocusSettingsOpen(false);
  }, []);

  const handleEnterFocusMode = useCallback((memberId: string) => {
    setSessionFocusMemberId(null);
    setDeviceFocusMember(memberId);
    setFocusMemberId(memberId);
  }, []);

  const handleOpenPersonalFocus = useCallback((memberId: string) => {
    const plan = planPersonalFocusOpen({
      memberId,
      personalFocusEnabled: settings.personalFocusEnabled,
      guestActive: guest.active,
      // Prefer React lock state; fall back to storage/URL so a stale lock cannot
      // be skipped by opening personal focus from the shared dashboard.
      lockedFocusMemberId: focusMemberId ?? getFocusMemberId(),
      familyPinConfigured: familyPinConfigured(members),
    });
    if (plan.type === 'open-session') {
      setPersonalFocusUnlock(null);
      setSessionFocusMemberId(plan.memberId);
      return;
    }
    if (plan.type === 'require-lock-pin') {
      setPersonalFocusUnlock({
        memberId: plan.memberId,
        lockedMemberId: plan.lockedMemberId,
      });
      return;
    }
    if (plan.type === 'restore-lock') {
      setPersonalFocusUnlock(null);
      setSessionFocusMemberId(null);
      setFocusMemberId(plan.lockedMemberId);
    }
  }, [settings.personalFocusEnabled, guest.active, focusMemberId, members]);

  const attachPersonalFocusUnlock = useCallback((handle: HiddenCornerGestureHandle | null) => {
    handle?.request();
  }, []);

  // Visible week shown by the calendar. Dashboard day changes do not move
  // this — see eventRanges below.
  const [visibleWeekStart, setVisibleWeekStart] = useState<Date>(() =>
    startOfWeek(new Date(), { weekStartsOn: settings.weekStartsOn }),
  );

  // Session calendar layout. Starts from the saved default (read synchronously
  // so the first paint matches) and keeps the last switcher choice until the
  // user changes that default in Settings.
  const [calendarLayout, setCalendarLayout] = useState<CalendarLayout>(() => readStoredCalendarLayout());
  const calendarLayoutTouched = useRef(false);
  const appliedCalendarDefault = useRef<CalendarLayout | null>(null);
  useEffect(() => {
    if (!settingsLoaded) return;
    const next = normalizeCalendarLayout(settings.defaultCalendarView);
    const settingChanged = appliedCalendarDefault.current !== null
      && appliedCalendarDefault.current !== next;
    const firstApply = appliedCalendarDefault.current === null;
    appliedCalendarDefault.current = next;
    if (firstApply && calendarLayoutTouched.current) return;
    if (!calendarLayoutTouched.current || settingChanged) {
      setCalendarLayout(next);
      if (settingChanged) calendarLayoutTouched.current = false;
    }
  }, [settingsLoaded, settings.defaultCalendarView]);

  const handleCalendarLayoutChange = useCallback((layout: CalendarLayout) => {
    calendarLayoutTouched.current = true;
    setCalendarLayout(layout);
  }, []);

  const [visibleMonthStart, setVisibleMonthStart] = useState<Date>(() =>
    buildMonthGrid(new Date(), settings.weekStartsOn).days[0],
  );
  const handleVisibleMonthChange = useCallback((gridStart: Date) => {
    setVisibleMonthStart((current) => (
      current.getTime() === gridStart.getTime() ? current : gridStart
    ));
  }, []);

  // Day currently selected on the Dashboard. Starts on today and moves forward
  // at local midnight (and when the page wakes after midnight) only while the
  // user is still looking at that previous today. A day they opened themselves
  // stays where they left it.
  const calendarToday = useLocalCalendarDay();
  const [dashboardDate, setDashboardDate] = useFollowToday();

  // Which windows to load. The calendar week follows visibleWeekStart; the
  // month grid follows visibleMonthStart (including adjacent-month days);
  // the dashboard follows dashboardDate.
  const eventRanges = useMemo(
    () => rangesForView({
      activeView,
      dashboardDate,
      visibleWeekStart,
      weekStartsOn: settings.weekStartsOn,
      calendarLayout,
      visibleMonthStart,
    }),
    [activeView, dashboardDate, visibleWeekStart, settings.weekStartsOn, calendarLayout, visibleMonthStart],
  );
  const eventRangeKey = eventRanges.map((range) => `${range.startMs}:${range.endMs}`).join('|');
  const eventRangesRef = useRef(eventRanges);
  eventRangesRef.current = eventRanges;
  const loadedRangesRef = useRef(loadedRanges);
  loadedRangesRef.current = loadedRanges;

  const refetchRanges = useCallback(async (
    ranges: { startMs: number; endMs: number }[],
  ) => {
    const seen = new Set<string>();
    for (const range of ranges) {
      const key = `${range.startMs}:${range.endMs}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await fetchEvents(new Date(range.startMs).toISOString(), new Date(range.endMs).toISOString());
    }
  }, [fetchEvents]);

  const refetchActiveRanges = useCallback(
    () => refetchRanges(eventRangesRef.current),
    [refetchRanges],
  );

  const { selectedDayLoading, isDayLoaded } = useEnsureEventRange({
    enabled: connected,
    activeView,
    dashboardDate,
    ranges: eventRanges,
    loadedRanges,
    fetchEvents,
  });

  // Event notifications (browser + HA mobile_app)
  // Kid Display and a temporary personal-focus session both suppress event alerts.
  useNotifications(screenEvents, client, !focusMember, settings.notificationMinutes);

  // Leaderboard is still a slide-over panel (not a full view); Chores is now
  // a real full-screen activeView (see PRD: dedicated chores screen).
  const [showLeaderboard, setShowLeaderboard] = useState(false);

  // Calendar list on connect. Event windows are loaded by useEnsureEventRange
  // so a dashboard date outside the visible week is fetched too.
  useEffect(() => {
    if (!connected) return;
    void fetchCalendars();
  }, [connected, fetchCalendars]);

  // Revalidate the windows on screen. Cached weeks are left alone until the
  // user comes back to them (useEnsureEventRange treats them as stale then).
  useEffect(() => {
    if (!connected) return;
    const interval = setInterval(() => {
      void refetchActiveRanges();
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [connected, refetchActiveRanges, eventRangeKey]);

  // Re-fetch when calendar colors or family members change so colors update
  // immediately, without recreating the 5-minute polling interval above.
  const colorRefreshRef = useRef({ connected, fetchCalendars, refetchRanges });
  colorRefreshRef.current = { connected, fetchCalendars, refetchRanges };
  const didColorRefreshMount = useRef(false);
  useEffect(() => {
    if (!didColorRefreshMount.current) {
      didColorRefreshMount.current = true;
      return;
    }
    if (!colorRefreshRef.current.connected) return;
    void colorRefreshRef.current.fetchCalendars();
    const ranges = loadedRangesRef.current.length > 0
      ? loadedRangesRef.current
      : eventRangesRef.current;
    void colorRefreshRef.current.refetchRanges(ranges);
  }, [settings.calendarColors, members]);

  const handleEventClick = useCallback((event: CalendarEvent) => {
    if (!guestMayMutateEvent(guest.active, 'edit')) return;
    setSelectedEvent(event);
    setPrefillDate(null);
    setPrefillTime(null);
    setShowModal(true);
  }, [guest.active]);

  const handleSlotClick = useCallback((date: string, hour: number) => {
    if (!guestMayMutateEvent(guest.active, 'create')) return;
    setSelectedEvent(null);
    setPrefillDate(date);
    setPrefillTime(`${String(hour).padStart(2, '0')}:00`);
    setShowModal(true);
  }, [guest.active]);

  const handleCloseModal = useCallback(() => {
    setShowModal(false);
    setSelectedEvent(null);
    setPrefillDate(null);
    setPrefillTime(null);
  }, []);

  const handleSaveEvent = useCallback(async (calendarId: string, data: EventFormData) => {
    if (!guestMayMutateEvent(guest.active, selectedEvent ? 'edit' : 'create')) return;
    const eventData = data.allDay
      ? {
          summary: data.summary,
          start_date: data.startDate,
          // HA's calendar API treats dtend as exclusive (the day AFTER the
          // last day of the event) and rejects dtstart === dtend with a
          // "minimum event duration" error. When the user picks the same
          // start/end date for a single-day all-day event, bump end_date to
          // the day after start_date so HA sees a valid >=1-day duration.
          end_date: data.endDate <= data.startDate
            ? format(addDays(new Date(`${data.startDate}T00:00:00`), 1), 'yyyy-MM-dd')
            : data.endDate,
          description: data.description || undefined,
        }
      : {
          summary: data.summary,
          start_date_time: `${data.startDate}T${data.startTime}:00`,
          end_date_time: `${data.endDate}T${data.endTime}:00`,
          description: data.description || undefined,
        };

    // Build rrule if recurrence is set (HA). Device calendars use structured recurrence.
    if (data.recurrence && data.recurrence !== 'none') {
      const freqMap = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY' } as const;
      const freq = freqMap[data.recurrence];
      const until = data.recurrenceEnd.replace(/-/g, '') + 'T235959Z';
      (eventData as Record<string, unknown>).rrule = `FREQ=${freq};UNTIL=${until}`;
      (eventData as Record<string, unknown>).recurrence = data.recurrence;
      (eventData as Record<string, unknown>).recurrenceEnd = data.recurrenceEnd;
    }

    try {
      if (selectedEvent) {
        // Editing an existing event — update in place rather than creating
        // a duplicate. `selectedEvent.calendarId` is the event's original
        // calendar; if the user changed the calendar in the form, move it
        // by deleting from the old calendar and creating on the new one
        // (HA's update_event can't move an event across entities).
        if (selectedEvent.hasStableId === false) {
          throw new Error("This event can't be edited — it has no stable ID from its calendar provider.");
        }
        if (selectedEvent.readOnly) {
          throw new Error('This calendar is read-only.');
        }
        assertWritableCalendarTarget(screenCalendars, calendarId);
        assertCanRelocateEvent(selectedEvent, calendarId);
        // Recurring device and signed-in events require an explicit scope — never silently rewrite a series.
        // Cross-calendar moves of those events are rejected above; same-calendar edits prompt here.
        if (
          (isDeviceCalendarEvent(selectedEvent) || isDirectCalendarEvent(selectedEvent))
          && selectedEvent.isPartOfSeries
          && calendarId === selectedEvent.calendarId
        ) {
          const timesChanged = occurrenceTimesChanged(selectedEvent, eventData);
          setRecurrenceScopeError(null);
          setRecurrenceScopePrompt({
            mode: 'edit',
            calendarId,
            eventId: selectedEvent.id,
            eventData,
            instanceStartMs: selectedEvent.instanceStartMs,
            seriesMasterId: selectedEvent.seriesMasterId,
            seriesStartMs: selectedEvent.seriesStartMs,
            allowAll: canOfferSeriesAllScope({
              timesChanged,
              seriesStartMs: selectedEvent.seriesStartMs,
            }),
          });
          return;
        }
        if (calendarId !== selectedEvent.calendarId) {
          // Create on the destination first. Deleting first loses the event if
          // create fails (read-only ICS target, network error, etc.).
          await relocateEventAcrossCalendars({
            fromCalendarId: selectedEvent.calendarId,
            toCalendarId: calendarId,
            eventId: selectedEvent.id,
            create: () => createEvent(calendarId, eventData),
            remove: () => deleteEvent(selectedEvent.calendarId, selectedEvent.id),
          });
        } else {
          try {
            await updateEvent(calendarId, selectedEvent.id, eventData);
          } catch (err) {
            // Many calendar providers (Google Calendar via HA, several
            // CalDAV backends, etc.) don't support in-place event updates
            // at all. Fall back to create-then-delete so editing still
            // works — the event gets a new id, but that's invisible to
            // the user since we refetch right after. Create first so a
            // failed recreate cannot destroy the only copy.
            if (err instanceof CalendarNotSupportedError) {
              await createEvent(calendarId, eventData);
              await deleteEvent(calendarId, selectedEvent.id);
            } else {
              throw err;
            }
          }
        }
      } else {
        await createEvent(calendarId, eventData);
      }

      await refetchActiveRanges();

      handleCloseModal();
    } catch (err) {
      console.error('Failed to save event:', err);
      // Re-throw so EventModal can surface an inline error to the user
      // instead of the save silently appearing to do nothing.
      throw err;
    }
  }, [selectedEvent, createEvent, updateEvent, deleteEvent, refetchActiveRanges, handleCloseModal, guest.active, screenCalendars]);

  const handleDeleteEvent = useCallback(async (calendarId: string, eventId: string) => {
    try {
      if (selectedEvent && selectedEvent.id === eventId && selectedEvent.hasStableId === false) {
        throw new Error("This event can't be deleted — it has no stable ID from its calendar provider.");
      }
      if (selectedEvent && selectedEvent.id === eventId && selectedEvent.readOnly) {
        throw new Error('This calendar is read-only.');
      }
      if (selectedEvent && selectedEvent.id === eventId && (isDeviceCalendarEvent(selectedEvent) || isDirectCalendarEvent(selectedEvent)) && selectedEvent.isPartOfSeries) {
        setRecurrenceScopeError(null);
        setRecurrenceScopePrompt({
          mode: 'delete',
          calendarId,
          eventId,
          instanceStartMs: selectedEvent.instanceStartMs,
          seriesMasterId: selectedEvent.seriesMasterId,
          seriesStartMs: selectedEvent.seriesStartMs,
          allowAll: true,
        });
        return;
      }
      await deleteEvent(calendarId, eventId);

      await refetchActiveRanges();

      handleCloseModal();
    } catch (err) {
      console.error('Failed to delete event:', err);
      throw err instanceof CalendarNotSupportedError
        ? new Error('This calendar does not support deleting events.')
        : err;
    }
  }, [selectedEvent, deleteEvent, refetchActiveRanges, handleCloseModal]);

  const handleRecurrenceScopeChoice = useCallback(async (scope: RecurrenceEditScope) => {
    const prompt = recurrenceScopePrompt;
    if (!prompt || recurrenceScopeBusy) return;
    setRecurrenceScopeBusy(true);
    setRecurrenceScopeError(null);
    if (scope === 'all' && !prompt.allowAll) {
      setRecurrenceScopeError('All events in the series is not available for this change.');
      setRecurrenceScopeBusy(false);
      return;
    }
    const options: EventMutationOptions = {
      scope,
      instanceStartMs: prompt.instanceStartMs,
      seriesMasterId: prompt.seriesMasterId,
      seriesStartMs: prompt.seriesStartMs,
    };
    try {
      if (prompt.mode === 'delete') {
        await deleteEvent(prompt.calendarId, prompt.eventId, options);
      } else if (prompt.eventData) {
        await updateEvent(prompt.calendarId, prompt.eventId, prompt.eventData, options);
      }
      setRecurrenceScopePrompt(null);
      await refetchActiveRanges();
      handleCloseModal();
    } catch (err) {
      console.error('Failed scoped recurring mutation:', err);
      // Keep the scope dialog open and surface the error — do not leave an
      // unhandled rejection from the void onChoose wrapper.
      setRecurrenceScopeError(
        err instanceof Error ? err.message : 'Failed to update recurring event.',
      );
    } finally {
      setRecurrenceScopeBusy(false);
    }
  }, [recurrenceScopePrompt, recurrenceScopeBusy, deleteEvent, updateEvent, refetchActiveRanges, handleCloseModal]);

  const handleEventReschedule = useCallback(async (event: CalendarEvent, newDate: string, newHour: number) => {
    if (!guestMayMutateEvent(guest.active, 'edit')) return;
    if (event.readOnly) return;
    // Recurring device events need an explicit scope dialog — drag would silently rewrite a series.
    if ((isDeviceCalendarEvent(event) || isDirectCalendarEvent(event)) && event.isPartOfSeries) return;
    try {
      const oldStart = new Date(event.start);
      const oldEnd = new Date(event.end);
      const durationMs = oldEnd.getTime() - oldStart.getTime();

      const patch = event.allDay
        ? {
            start_date: newDate,
            end_date: format(new Date(new Date(newDate).getTime() + durationMs), 'yyyy-MM-dd'),
          }
        : (() => {
            const pad = (n: number) => String(n).padStart(2, '0');
            const newStartDt = `${newDate}T${pad(newHour)}:00:00`;
            const newEndTime = new Date(new Date(newStartDt).getTime() + durationMs);
            const newEndDt = `${format(newEndTime, 'yyyy-MM-dd')}T${pad(newEndTime.getHours())}:${pad(newEndTime.getMinutes())}:00`;
            return { start_date_time: newStartDt, end_date_time: newEndDt };
          })();

      try {
        await updateEvent(event.calendarId, event.id, patch);
      } catch (err) {
        // Same fallback as handleSaveEvent: calendars without update
        // support need delete + recreate to move an event via drag.
        if (err instanceof CalendarNotSupportedError) {
          await deleteEvent(event.calendarId, event.id);
          await createEvent(event.calendarId, { ...patch, summary: event.title, description: event.description });
        } else {
          throw err;
        }
      }

      await refetchActiveRanges();
    } catch (err) {
      console.error('Failed to reschedule event:', err);
    }
  }, [updateEvent, deleteEvent, createEvent, refetchActiveRanges, guest.active]);

  const handleAddEvent = useCallback(() => {
    if (!guestMayMutateEvent(guest.active, 'create')) return;
    setSelectedEvent(null);
    // Default new events to the day currently selected on the dashboard.
    setPrefillDate(activeView === 'dashboard' ? format(dashboardDate, 'yyyy-MM-dd') : null);
    setPrefillTime(null);
    setShowModal(true);
  }, [activeView, dashboardDate, guest.active]);

  const handleChangeView = useCallback(
    (view: SidebarView) => {
      if (view === 'settings' && !guestCanSee(guest.active, 'settings')) return;
      // Leaderboard opens as an overlay, doesn't change the main view.
      // Chores is a real activeView now (dedicated full-screen view).
      if (view === 'leaderboard') {
        setShowLeaderboard(true);
        return;
      }
      // All other views: close any open panel and switch view
      setShowLeaderboard(false);
      setActiveView(view);
    },
    [guest.active],
  );

  useEffect(() => {
    const ha = client();
    if (!connected || !ha) return undefined;
    let cancelled = false;
    const ids: number[] = [];
    const watch = (eventType: string, handler: (event: { data?: { view?: unknown } }) => void) => {
      ha.subscribeEvents(eventType, (event) => {
        handler(event as { data?: { view?: unknown } });
      }).then((id) => {
        if (cancelled) ha.unsubscribe(id);
        else ids.push(id);
      }).catch((err) => {
        console.warn(`[beacon] ${eventType} subscription failed`, err);
      });
    };
    watch('beacon_navigate', (event) => {
      const view = normalizeNavigateView(event?.data?.view);
      if (view) handleChangeView(view);
    });
    watch('beacon_chore_completed', () => {
      void refreshChores();
    });
    return () => {
      cancelled = true;
      ids.forEach((id) => ha.unsubscribe(id));
    };
  }, [client, connected, handleChangeView, refreshChores]);

  const handleClosePanel = useCallback(() => {
    setShowLeaderboard(false);
  }, []);

  // Checklist check-offs use the chore's assignee (same as Chores / Kid
  // Display). A guest check-off also sets `by: 'guest'`. An unassigned
  // check-off has no member, so it awards no points.
  const checklistScope = useMemo(() => ({
    chores: chartChores,
    members,
    completions,
    guestActive: guest.active,
  }), [chartChores, members, completions, guest.active]);
  const completedChoreIds = useMemo(
    () => checklistCompletedIds(checklistScope),
    [checklistScope],
  );
  const guestCheckedChoreIds = useMemo(
    () => checklistGuestCheckedIds(checklistScope),
    [checklistScope],
  );

  const handleToggleChore = useCallback(
    (choreId: string) => {
      const plan = planChecklistToggle({ ...checklistScope, choreId });
      if (plan.action === 'uncomplete') {
        uncompleteChore(choreId, plan.memberId);
      } else {
        completeChore(choreId, plan.memberId, plan.by);
      }
    },
    [checklistScope, completeChore, uncompleteChore],
  );

  useEffect(() => {
    if (guest.active && activeView === 'settings') setActiveView('dashboard');
    if (guest.active) {
      setFocusSettingsOpen(false);
      setSessionFocusMemberId(null);
    }
  }, [guest.active, activeView]);

  // Handle onboarding completion
  const handleOnboardingComplete = useCallback(async (haUrl: string, haToken: string) => {
    await auth.saveManualToken(haUrl, haToken);
    patchConfig({ ha_url: haUrl, ha_token: haToken });
    window.location.reload();
  }, [auth]);

  const handleAddonConnect = useCallback(async (addonUrl: string) => {
    await saveAddonConnection(addonUrl);
    window.location.reload();
  }, []);

  // Must stay above the loading/onboarding returns. Calling this hook only
  // after those early exits changes the hook count between renders and
  // React tears the tree down (minified error #310) once pairing finishes.
  const handleRefreshChores = useCallback(() => {
    void refreshChores();
    setFocusChoresTick((tick) => tick + 1);
  }, [refreshChores]);

  const handleOAuthStart = useCallback((haUrl: string) => {
    auth.startOAuth(haUrl);
  }, [auth]);

  // Keyboard shortcuts for quick view switching
  useEffect(() => {
    const viewMap: Record<string, SidebarView> = {
      '1': 'dashboard',
      '2': 'calendar',
      '3': 'chores',
      '4': 'grocery',
      '5': 'tasks',
      '6': 'leaderboard',
      '7': 'music',
      '8': 'photos',
      '9': 'timer',
      '0': 'settings',
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept when typing in inputs
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Number keys must not bypass a locked kiosk or a Kid Display assignment.
      if (focusMemberId) return;
      if (settings.kioskMode && !kioskNavRevealed) return;

      const view = viewMap[e.key];
      if (view) {
        if (view === 'settings' && !guestCanSee(guest.active, 'settings')) return;
        e.preventDefault();
        setActiveView(view);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [settings.kioskMode, kioskNavRevealed, guest.active, focusMemberId]);

  const sidebarPos = settings.sidebarPosition || 'left';
  const showNav = kioskNavVisible(settings.kioskMode, settings.kioskRevealGesture, kioskNavRevealed);
  const offerKioskGesture = shouldOfferKioskGesture(settings.kioskMode, settings.kioskRevealGesture);
  const offerGuestGesture = guestPinConfigured(settings.guestPin) || guest.active;
  const nightMode = (
    <NightMode
      active={nightActive}
      brightness={settings.nightModeBrightness}
      clockOnly={settings.nightModeClockOnly}
      timeFormat={settings.timeFormat}
      hotCorner={kioskHotCorner(sidebarPos)}
    />
  );

  // Show loading screen while checking stored credentials.
  if (auth.state.loading) {
    return <BootScreen />;
  }

  // Show onboarding ONLY when running as a standalone app with no HA connection configured.
  // Skip if: __BEACON_CONFIG__ exists (add-on injected it), or env token set, or already onboarded,
  // or running in an iframe (HA ingress), or URL has /ingress/ path.
  const isHaManaged = !!(
    window.__BEACON_CONFIG__ ||
    import.meta.env.VITE_HA_TOKEN ||
    window !== window.parent ||
    window.location.pathname.includes('/ingress/')
  );
  if (!demoMode && !onDeviceMode && !isHaManaged && !auth.state.isOnboarded) {
    return (
      <OnboardingView
        onComplete={handleOnboardingComplete}
        onOAuthStart={handleOAuthStart}
        onAddonConnect={handleAddonConnect}
        onTryDemo={() => { void startDemoMode(); }}
        onUseOnDevice={() => { void startOnDeviceMode(); }}
      />
    );
  }

  // Kid Display mode: replace the entire shell (same pattern as onboarding)
  const showVoiceAssist = haUi && voiceAssistVisible(settings.voiceButton);
  const voiceControl = showVoiceAssist ? (
    <VoiceAssist
      placement={showNav ? (sidebarPos === 'right' ? 'sidebar-right' : sidebarPos === 'bottom' ? 'sidebar-bottom' : 'sidebar-left') : 'kiosk'}
      getClient={client}
      onNavigate={handleChangeView}
      onRefreshChores={handleRefreshChores}
    />
  ) : null;

  const settingsView = (
    <SettingsView
      settings={settings}
      onUpdateSettings={updateSettings}
      onResetSettings={resetSettings}
      onExportSettings={exportSettings}
      onImportSettings={importSettings}
      onClearLocalStorage={clearLocalStorage}
      fontStatus={fontStatus}
      members={members}
      onAddMember={addMember}
      onUpdateMember={updateMember}
      onRemoveMember={removeMember}
      connected={connected}
      haStatus={haStatus}
      haUrl={getConfig().ha_url}
      addonUrl={getAddonBaseUrl() ?? ''}
      onDisconnectAddon={getAddonBaseUrl() || demoMode || onDeviceMode ? switchConnectionMode : undefined}
      remoteUi={onDeviceMode ? undefined : remoteUi}
      demoMode={demoMode}
      onDeviceMode={onDeviceMode}
      icsFeeds={onDeviceMode ? ics : undefined}
      deviceCalendars={onDeviceMode ? deviceCals : undefined}
      directCalendars={onDeviceMode ? directCals : undefined}
      calendars={calendars}
      onEnterFocusMode={handleEnterFocusMode}
      focusSection={settingsFocusSection}
    />
  );

  // An unknown ?display= id must not fall through to the parent shell.
  if (focusInvalid) {
    return (
      <I18nContext.Provider value={i18n}>
        <FocusMissingMember
          members={members}
          corner={kioskHotCorner(sidebarPos)}
          onExit={handleExitFocus}
        />
        {nightMode}
      </I18nContext.Provider>
    );
  }

  if (focusMember) {
    return (
      <I18nContext.Provider value={i18n}>
        <FocusView
          memberId={focusMember.id}
          settings={settings}
          events={dashboardEvents}
          weather={weather}
          onExit={focusVariant === 'session' ? handleExitSessionFocus : handleExitFocus}
          onOpenSettings={() => setFocusSettingsOpen(true)}
          settingsOpen={focusSettingsOpen}
          guestActive={guest.active}
          onEnterGuest={guest.enter}
          onExitGuest={guest.exit}
          choresTick={focusChoresTick}
          voiceButtons={showVoiceAssist}
          variant={focusVariant}
          styleOverride={focusVariant === 'session' && focusMember.role === 'parent' ? 'older' : undefined}
        />
        {focusSettingsOpen && !guest.active ? (
          <FocusSettingsOverlay onClose={() => setFocusSettingsOpen(false)}>
            {settingsView}
          </FocusSettingsOverlay>
        ) : null}
        {showVoiceAssist && (
          <VoiceAssist
            placement="kiosk"
            getClient={client}
            onNavigate={handleChangeView}
            onRefreshChores={handleRefreshChores}
          />
        )}
        {haUi && <IntercomCall onActivityChange={onIntercomActivity} />}
        {nightMode}
        <DisplayScreenSaver settings={settings} suppressed={intercomActive || focusSettingsOpen} weatherText={weatherText} />
      </I18nContext.Provider>
    );
  }

  // Focus member requested but members not loaded yet (fresh device cache):
  // hold on a lightweight loading screen instead of flashing the full app.
  if (focusMemberId && members.length === 0 && !focusLoadTimedOut) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: 'var(--bg-primary)' }}>
        <div style={{ textAlign: 'center', color: 'var(--text-muted)' }}>Loading...</div>
        {nightMode}
      </div>
    );
  }

  return (
    <I18nContext.Provider value={i18n}>
    <TimerProvider>
    <div
      className={`beacon ${showNav ? `beacon--sidebar-${sidebarPos}` : 'beacon--kiosk'} ${isIngress ? 'beacon--ingress' : ''} ${compact ? 'beacon--compact' : ''} ${showVoiceAssist ? 'beacon--voice' : ''} ${settings.backgroundImage || settings.backgroundImagePortrait ? 'beacon--with-background' : ''}`}
      style={{ '--beacon-background-scrim': `${backgroundScrimOpacity(settings.backgroundImageStrength) * 100}%` } as CSSProperties}
    >
      <BackgroundImage
        imageId={settings.backgroundImage}
        portraitImageId={settings.backgroundImagePortrait}
        strength={settings.backgroundImageStrength}
        blur={settings.backgroundImageBlur}
      />
      {/* Kiosk hides the sidebar until the corner gesture (or Escape) reveals it. */}
      {(offerKioskGesture || offerGuestGesture) && !personalFocusUnlock && (
        <HiddenCornerGesture
          purpose={offerKioskGesture ? 'kiosk' : 'guest'}
          corner={kioskHotCorner(sidebarPos)}
          members={members}
          guestPin={settings.guestPin}
          guestActive={guest.active}
          onEnterGuest={guest.enter}
          onExitGuest={guest.exit}
          onGrantedChange={(granted) => {
            if (guest.active) return;
            setKioskNavRevealed(granted);
          }}
        />
      )}
      {personalFocusUnlock && (
        <HiddenCornerGesture
          ref={attachPersonalFocusUnlock}
          purpose="kid-display"
          memberName={
            members.find((member) => member.id === personalFocusUnlock.lockedMemberId)?.name
            ?? personalFocusUnlock.lockedMemberId
          }
          corner={kioskHotCorner(sidebarPos)}
          members={members}
          guestPin={settings.guestPin}
          guestActive={guest.active}
          onEnterGuest={guest.enter}
          onExitGuest={guest.exit}
          onDismiss={() => setPersonalFocusUnlock(null)}
          onGrantedChange={(granted) => {
            if (!granted) return;
            // Opening a view must not drop the device Kid Display assignment.
            const nextMemberId = personalFocusUnlock.memberId;
            setPersonalFocusUnlock(null);
            setSessionFocusMemberId(nextMemberId);
          }}
        />
      )}
      {guest.active && <GuestBadge />}
      {setupChecklist.show && !focusMemberId && activeView !== 'settings' && (
        <SetupChecklist
          progress={setupChecklist.progress}
          onOpenSection={openSettingsSection}
          onSkip={setupChecklist.dismiss}
          onDeviceMode={noHaSetupSteps}
        />
      )}
      {showNav && (
        <Sidebar
          activeView={activeView}
          onChangeView={handleChangeView}
          position={sidebarPos}
          showSettings={guest.canSee('settings')}
          hiddenTabs={effectiveHiddenTabs}
        />
      )}

      {/* Main content area */}
      <div className="beacon-main">
        {activeView === 'dashboard' ? (
          <>
            <DashboardView
              events={dashboardEvents}
              weather={weather}
              chores={settings.choresEnabled ? chartChores : []}
              completedChoreIds={completedChoreIds}
              onToggleChore={handleToggleChore}
              guestCheckedChoreIds={guestCheckedChoreIds}
              todoItems={dashboardTasks.items}
              onToggleTodo={dashboardTasks.toggleItem}
              onWeatherClick={() => setActiveView('weather')}
              onEventClick={guest.canSee('editEvents') ? handleEventClick : undefined}
              members={members}
              taskmateUsers={dashboardTasks.users}
              layout={settings.dashboardLayout}
              advancedDashboard={settings.advancedDashboard}
              hideDashboardSidebar={settings.hideDashboardSidebar}
              dashboardEditAccess={settings.dashboardEditAccess}
              timeFormat={settings.timeFormat}
              selectedDate={dashboardDate}
              onSelectedDateChange={setDashboardDate}
              eventsLoading={selectedDayLoading}
              isDayLoaded={isDayLoaded}
              onPlanMeals={() => setActiveView('meals')}
              groceryListId={settings.defaultGroceryList || 'beacon-shopping'}
              grocyExpiringEnabled={settings.grocyExpiringEnabled}
              grocyMissingEnabled={settings.grocyMissingEnabled}
              guestActive={guest.active}
              homeSensorsEnabled={settings.homeSensorsEnabled}
              homeSensors={settings.homeSensors}
              grocyEnabled={settings.grocyEnabled}
              connected={connected}
              mealieSkipDuplicates={settings.mealieSkipDuplicates === true}
              hiddenMenuMealTypes={settings.hiddenMenuMealTypes}
              mealTypeLabels={settings.mealTypeLabels}
              onOpenPersonalFocus={handleOpenPersonalFocus}
              personalFocusEnabled={settings.personalFocusEnabled && !guest.active}
            />
            <OmniAdd
              onAddEvent={handleAddEvent}
              allowAddEvent={guest.canSee('createEvents')}
              onAddGroceryItem={() => setActiveView('grocery')}
              onAddChore={() => handleChangeView('chores')}
              onNavigateTimer={() => setActiveView('timer')}
              sidebarPosition={sidebarPos}
            />
            {settings.magicImport && !settings.kioskMode && guest.canSee('magicImport') && (
              <button
                type="button"
                className={`settings-btn settings-btn--primary magic-import-launch${showVoiceAssist ? ' magic-import-launch--beside-voice' : ''}`}
                onClick={() => setShowImport(true)}
              >
                {t('import.open')}
              </button>
            )}
          </>
        ) : activeView === 'chores' ? (
          settings.choresEnabled ? (
            <ChoresView guestActive={guest.active} />
          ) : (
            <div className="chores-empty" style={{ padding: 48 }}>
              {t('app.choresDisabled')}
            </div>
          )
        ) : activeView === 'music' ? (
          <MusicView
            activePlayer={music.activePlayer}
            players={music.players}
            selectedPlayerId={music.selectedPlayerId}
            onPlay={music.play}
            onPause={music.pause}
            onNext={music.next}
            onPrevious={music.previous}
            onSetVolume={music.setVolume}
            onSelectPlayer={music.selectPlayer}
          />
        ) : activeView === 'settings' ? (
          settingsView
        ) : activeView === 'meals' ? (
          <MealsView
            weekStartsOn={settings.weekStartsOn}
            groceryListId={settings.defaultGroceryList || 'beacon-shopping'}
            mealieSkipDuplicates={settings.mealieSkipDuplicates === true}
            hiddenMealsPageMealTypes={settings.hiddenMealsPageMealTypes}
            mealTypeLabels={settings.mealTypeLabels}
          />
        ) : activeView === 'grocery' ? (
          <GroceryView
            defaultListId={settings.defaultGroceryList || undefined}
            mode="grocery"
            groceryListIds={settings.groceryListIds}
            grocyEnabled={settings.grocyEnabled}
            connected={connected}
          />
        ) : activeView === 'tasks' ? (
          <GroceryView mode="tasks" groceryListIds={settings.groceryListIds} />
        ) : activeView === 'timer' ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', padding: 24 }}>
            <Timer />
          </div>
        ) : activeView === 'weather' ? (
          <WeatherView />
        ) : activeView === 'photos' ? (
          <PhotoFrame
            showWeather={settings.showWeatherOnPhotos}
            weatherText={weatherText}
            intervalSeconds={settings.photoInterval}
            photoDirectory={settings.photoDirectory}
            musicPlayer={musicOn ? music.activePlayer : null}
            onMusicPlay={() => music.activePlayer && music.play(music.activePlayer.entity_id)}
            onMusicPause={() => music.activePlayer && music.pause(music.activePlayer.entity_id)}
            onMusicNext={() => music.activePlayer && music.next(music.activePlayer.entity_id)}
            onMusicPrevious={() => music.activePlayer && music.previous(music.activePlayer.entity_id)}
            onMusicSetVolume={(v) => music.activePlayer && music.setVolume(v, music.activePlayer.entity_id)}
            onBack={() => setActiveView('dashboard')}
          />
        ) : (
          <>
            {/* Header */}
            <header className="beacon-header">
              <div className="header-left">
                <span className="header-family-name">{settings.familyName}</span>
                <span className="header-separator" />
                <span className="header-date">{format(calendarToday, 'EEEE, MMMM d, yyyy', { locale: i18n.dateLocale })}</span>
                {connectingIndicator && (
                  <div className="connection-status">
                    <span className="connection-dot" />
                    {t('app.connecting')}
                  </div>
                )}
              </div>
              <div className="header-right">
                {settings.magicImport && !settings.kioskMode && guest.canSee('magicImport') && (
                  <button
                    type="button"
                    className="settings-btn magic-import-header-btn"
                    onClick={() => setShowImport(true)}
                  >
                    {t('import.open')}
                  </button>
                )}
                <Clock />
              </div>
            </header>

            {/* Family filter pills — above the calendar */}
            <div className="filter-bar">
              <FamilyFilter
                calendars={screenCalendars}
                hiddenCalendars={hiddenCalendars}
                permanentlyHiddenCalendars={settings.permanentlyHiddenCalendars}
                onToggle={handleToggleCalendar}
              />
            </div>

            {/* Calendar Body — two-column on desktop */}
            <div className="beacon-body beacon-body--two-col">
              <div className="beacon-body-calendar">
                <CalendarUnreachableNote
                  show={
                    calendarHaUnreachable
                    && connectionBanners
                    && haStatus !== 'not_configured'
                  }
                />
                {calendarLayout === 'month' ? (
                  <MonthCalendar
                    events={screenEvents}
                    hiddenCalendars={calendarsHiddenInView}
                    onEventClick={handleEventClick}
                    onSlotClick={handleSlotClick}
                    allowCreate={guest.canSee('createEvents')}
                    allowEdit={guest.canSee('editEvents')}
                    onVisibleMonthChange={handleVisibleMonthChange}
                    weekStartsOn={settings.weekStartsOn}
                    calendarLayout={calendarLayout}
                    onCalendarLayoutChange={handleCalendarLayoutChange}
                    isDayLoaded={isDayLoaded}
                  />
                ) : (
                  <WeekCalendar
                    events={screenEvents}
                    hiddenCalendars={calendarsHiddenInView}
                    onEventClick={handleEventClick}
                    onSlotClick={handleSlotClick}
                    onEventReschedule={guest.canSee('editEvents') ? handleEventReschedule : undefined}
                    allowCreate={guest.canSee('createEvents')}
                    allowEdit={guest.canSee('editEvents')}
                    onVisibleWeekChange={setVisibleWeekStart}
                    weekStartsOn={settings.weekStartsOn}
                    calendarLayout={calendarLayout}
                    onCalendarLayoutChange={handleCalendarLayoutChange}
                  />
                )}
              </div>
              <CalendarSidebar
                events={calendarEvents}
                chores={settings.choresEnabled ? chartChores : []}
                completedChoreIds={completedChoreIds}
                onToggleChore={handleToggleChore}
                guestCheckedChoreIds={guestCheckedChoreIds}
                todoItems={dashboardTasks.items}
                onToggleTodo={dashboardTasks.toggleItem}
                members={members}
              />
            </div>

            {/* Omni-Add FAB */}
            <OmniAdd
              onAddEvent={handleAddEvent}
              allowAddEvent={guest.canSee('createEvents')}
              onAddGroceryItem={() => setActiveView('grocery')}
              onAddChore={() => handleChangeView('chores')}
              onNavigateTimer={() => setActiveView('timer')}
              sidebarPosition={sidebarPos}
            />
          </>
        )}
      </div>

      {/* Event Modal */}
      {showModal && (
        <EventModal
          event={selectedEvent}
          calendars={calendarsSelectableInEventModal(screenCalendars, selectedEvent)}
          defaultCalendarId={settings.defaultCalendar}
          onSave={handleSaveEvent}
          onDelete={handleDeleteEvent}
          allowDelete={guest.canSee('deleteEvents') && !selectedEvent?.readOnly}
          onClose={handleCloseModal}
          prefillDate={prefillDate}
          prefillTime={prefillTime}
          inert={!!recurrenceScopePrompt}
        />
      )}

      {recurrenceScopePrompt && (
        <RecurrenceScopeDialog
          mode={recurrenceScopePrompt.mode}
          busy={recurrenceScopeBusy}
          error={recurrenceScopeError}
          allowAll={recurrenceScopePrompt.allowAll}
          onChoose={(scope) => { void handleRecurrenceScopeChoice(scope); }}
          onCancel={() => {
            if (recurrenceScopeBusy) return;
            setRecurrenceScopePrompt(null);
            setRecurrenceScopeError(null);
          }}
        />
      )}

      {showImport && settings.magicImport && !settings.kioskMode && (
        <MagicImportModal
          calendars={screenCalendars}
          members={members}
          guestMode={guest.active}
          defaultCalendarId={settings.defaultCalendar}
          defaultGroceryListId={settings.defaultGroceryList}
          defaultTodoListId="beacon-todo"
          defaultDurationMinutes={settings.defaultEventDuration}
          locale={settings.locale}
          grocyEnabled={settings.grocyEnabled}
          useHaAgent={settings.magicImportUseHaAgent}
          haConfigured={haStatus !== 'not_configured'}
          aiTaskEntityId={settings.magicImportAiTaskEntity}
          getClient={client}
          onCreateEvent={createEvent}
          onClose={() => setShowImport(false)}
          onCommitted={() => { void refetchActiveRanges(); }}
        />
      )}

      {/* Leaderboard Slide Panel */}
      <Leaderboard
        open={showLeaderboard}
        onClose={handleClosePanel}
      />
      {showLeaderboard && (
        <div
          className="slide-panel-backdrop"
          onClick={handleClosePanel}
        />
      )}

      {/* GroceryView is now rendered as a full view above */}

      {/* Now Playing bar — Music tab on, and a player actually playing.
          Hidden on the Music and Photos views (Photos has its own overlay). */}
      <PersistentNowPlaying
        hiddenTabs={effectiveHiddenTabs}
        activeView={activeView}
        player={music.activePlayer}
        onPlay={() => music.play(music.activePlayer!.entity_id)}
        onPause={() => music.pause(music.activePlayer!.entity_id)}
        onNext={() => music.next(music.activePlayer!.entity_id)}
        onPrevious={() => music.previous(music.activePlayer!.entity_id)}
        onSetVolume={(v) => music.setVolume(v, music.activePlayer!.entity_id)}
        onExpand={() => setActiveView('music')}
      />

      {haUi && <IntercomCall onActivityChange={onIntercomActivity} />}
      {/* Screen saver / dim mode */}
      {nightMode}
      <DisplayScreenSaver settings={settings} suppressed={intercomActive} weatherText={weatherText} />

      {/* Demo indicator — only show outside of add-on ingress / on-device */}
      {!connected && !isHaManaged && connectionBanners && (
        <div className="demo-badge">{t('app.demoMode')}</div>
      )}
      {voiceControl}
      <ActiveTimerChip
        showRunning={activeView !== 'timer'}
        onOpen={() => handleChangeView('timer')}
      />
      <ToastHost />
    </div>
    </TimerProvider>
    </I18nContext.Provider>
  );
}
