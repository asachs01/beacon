import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { normalizeBackgroundImageSettings } from '../display/background-image';
import { getConfig } from '../config';
import { loadDataSync, loadServerData, saveData } from '../api/beacon-store';
import {
  DEFAULT_BODY_FONT,
  DEFAULT_HEADING_FONT,
  normalizeFontSelection,
  type FontSelection,
} from '../fonts/selection';
import { normalizeCalendarLayout, type CalendarLayout } from '../types';
import { isAddOn } from '../utils/ha-env';
import { publishChoreResetTime } from '../api/chore-reset-time';
import { publishChoreWeekStart } from '../api/chore-week-start';
import { normalizeHomeSensorSettings, type HomeSensorPick } from '../home-sensors/settings';
import { applyCalendarViewFilterMigration } from './useCalendarViewFilter';
import { normalizeHiddenTabs, type HideableTab } from '../display/hidden-tabs';
import { normalizeScreenSaverMode } from '../display/screen-saver-mode';
import {
  normalizeDashboardEditAccess,
  type DashboardEditAccess,
} from '../display/dashboard-edit-access';
import {
  normalizeHiddenMealTypes,
  normalizeMealTypeLabels,
  type MealTypeLabels,
} from '../meals/settings';
import type { MealType } from '../types/meals';
import { normalizeScreenSaverPhotoFit } from '../display/screen-saver-photo-fit';
import {
  normalizeScreenSaverCameraEntity,
  normalizeScreenSaverTiles,
} from '../display/screen-saver-tiles';
import { normalizePersonalFocusIdleMinutes } from '../display/personal-focus';
import { isDemoMode } from '../demo/mode';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BeaconSettings {
  // General
  familyName: string;
  saveConfigInBrowser: boolean;
  defaultView: 'dashboard' | 'calendar' | 'grocery' | 'tasks' | 'music' | 'photos';
  timeFormat: '12h' | '24h';
  weekStartsOn: 0 | 1; // 0 = Sunday, 1 = Monday
  locale: string;

  // Appearance
  themeId: string;
  autoDarkMode: boolean;
  darkModeStart: string; // "HH:mm"
  darkModeEnd: string;   // "HH:mm"
  fontScale: 'normal' | 'large' | 'extra-large';
  /** Heading face. Defaults to Fraunces, the face Beacon shipped with. */
  headingFont: FontSelection;
  /** Body face. Defaults to Inter, the face Beacon shipped with. */
  bodyFont: FontSelection;
  /**
   * Uploaded background picture, by its id on the Beacon server. Used on
   * landscape screens, and on portrait screens without a portrait picture.
   * Empty shows the theme's plain background.
   */
  backgroundImage: string;
  /** Optional picture for portrait screens, by its id on the Beacon server. */
  backgroundImagePortrait: string;
  /** How much of the picture shows through the theme background, 10 to 100 percent. */
  backgroundImageStrength: number;
  /** Blur on the picture, 0 to 20 px. */
  backgroundImageBlur: number;
  sidebarPosition: 'left' | 'right' | 'bottom';
  /**
   * Tabs left out of the sidebar, the phone's bottom bar and its More menu.
   * Shared by every screen. Settings can't be hidden, and at least one other
   * tab stays. Only the menus change: a hidden tab's page still opens by
   * number key or a beacon_navigate event.
   */
  hiddenTabs: HideableTab[];

  // Calendar
  /** Layout shown when the calendar tab opens. The switcher can change it for the session. */
  defaultCalendarView: CalendarLayout;
  defaultCalendar: string;
  /**
   * Calendar ids switched off in Settings → Calendar. Hidden on the calendar
   * and the dashboard, and omitted from the filter pills. A pill tap does not
   * write this list. The one-time view-filter migration clears ids that were
   * already here; hides chosen after that stay.
   */
  permanentlyHiddenCalendars: string[];
  /**
   * 0 until the first load moves permanentlyHiddenCalendars into the calendar
   * view filter. 1 after that load. A later Settings hide is not moved again.
   */
  calendarViewFilterMigration: number;
  /**
   * Calendar ids left off every calendar view and card while guest mode is on.
   * Missing ids stay visible. Empty means every calendar's hide flag is off.
   */
  guestHiddenCalendars: string[];
  calendarColors: Record<string, string>;
  defaultEventDuration: 30 | 60 | 120;
  notificationMinutes: 5 | 10 | 15 | 30;

  // Integrations
  weatherEntity: string;
  grocyEnabled: boolean;
  /** Dashboard card for sensor/binary_sensor Grocy expiring products. Off until enabled. */
  grocyExpiringEnabled: boolean;
  /** Dashboard card for Grocy missing / low-stock products. Off until enabled. */
  grocyMissingEnabled: boolean;
  anylistEnabled: boolean;
  /**
   * Hide a read-only Mealie meal when Beacon already has the same title on
   * that day and meal slot. Off keeps both meals, which is the previous
   * planner behavior.
   */
  mealieSkipDuplicates: boolean;
  /**
   * MealType ids hidden on the dashboard Menu card (#399). Empty shows all
   * four slots. Does not delete stored meals or change Mealie ids.
   */
  hiddenMenuMealTypes: MealType[];
  /**
   * MealType ids hidden on the Meals week page (#399). Independent of the
   * Menu card list.
   */
  hiddenMealsPageMealTypes: MealType[];
  /**
   * Optional display names keyed by MealType. Blank falls back to i18n, so
   * Quebec French can label Breakfast as Déjeuner without a new locale.
   */
  mealTypeLabels: MealTypeLabels;
  defaultGroceryList: string;
  groceryListIds: string[];
  shoppingEntity: string;
  musicDefaultPlayer: string;
  photoDirectory: string;
  photoInterval: number;
  photoTransition: 'fade' | 'slide';
  showWeatherOnPhotos: boolean;
  /**
   * Home sensors dashboard card. Off until a parent turns it on, so existing
   * installs keep the dashboard they already have. The card is also absent
   * from the Family and Classic presets until someone adds it in edit mode.
   */
  homeSensorsEnabled: boolean;
  /**
   * Entities shown on the Home sensors card. Each may set a friendly name
   * and an icon. Empty until someone picks them. A reading that Home
   * Assistant has not updated for 3 hours is shown as stale, not as the
   * last value.
   */
  homeSensors: HomeSensorPick[];

  // Dashboard
  dashboardLayout: 'default' | 'classic' | 'compact';
  advancedDashboard: boolean;
  /**
   * Settings → Appearance → Hide Sidebar, right under Sidebar Position.
   * Off by default. On removes the dashboard's right sidebar — the Menu,
   * Tasks and shopping cards — from both the normal and the advanced
   * dashboard layouts. The cards stay in the layout; turning it back off
   * brings the sidebar back.
   */
  hideDashboardSidebar: boolean;
  /**
   * Settings → Appearance → Edit Dashboard access. Controls the Edit Dashboard
   * button on the advanced dashboard: open, family-PIN gated, or hidden.
   * Guest mode always hides the button regardless of this setting (#385).
   */
  dashboardEditAccess: DashboardEditAccess;

  // Display
  screenSaverEnabled: boolean;
  /** What the screensaver shows after idle. Clock matches previous versions. */
  screenSaverMode: 'clock' | 'photos' | 'photos_clock' | 'camera' | 'camera_clock';
  /**
   * How screensaver photos fill the screen. Cover (default) crops to fill;
   * contain letterboxes so the whole image fits (#430 / Discussion #429).
   */
  screenSaverPhotoFit: 'cover' | 'contain';
  /**
   * Home Assistant camera entity for camera screensaver modes. Empty until
   * chosen. Camera modes need a Beacon server that can proxy camera_proxy.
   */
  screenSaverCameraEntity: string;
  /**
   * Up to three Home Assistant entity ids shown as read-only screensaver
   * tiles. Tiles are general entity state, not camera-only.
   */
  screenSaverTiles: string[];
  dimTimeout: number;       // minutes
  screenSaverTimeout: number; // minutes
  alwaysOnDisplay: boolean;
  showSeconds: boolean;
  kioskMode: boolean;
  /** When kiosk mode is on, the corner gesture can temporarily reveal navigation. */
  kioskRevealGesture: boolean;
  /**
   * 4–6 digit PIN that starts guest mode from the corner gesture. Empty means
   * guest mode is off. Guest mode limits what this screen shows. It is not a
   * security boundary: Home Assistant and Beacon stay reachable on the network.
   */
  guestPin: string;
  /**
   * Hours before guest mode ends on its own. Null means no timeout.
   * A family PIN can leave guest mode. When no family PIN is set, the guest
   * PIN leaves it, or the corner gesture alone when neither PIN is set.
   * Clearing or changing the guest PIN ends an active session.
   */
  guestTimeoutHours: number | null;
  /**
   * Hold-to-talk button on the wall. The literal default is on. On first
   * load, a standalone browser turns it off until someone enables it; the
   * Home Assistant add-on leaves it on.
   */
  voiceButton: boolean;
  /**
   * Import button on the dashboard and calendar. The literal default is on.
   * On first load, a standalone browser turns it off until someone enables
   * it; the Home Assistant add-on leaves it on. A saved true/false wins.
   */
  magicImport: boolean;
  /**
   * Ask Home Assistant's conversation agent to read pasted text. On by
   * default, including when the key has never been stored. Off forces the
   * local parser. A saved true/false wins and does not rewrite other keys.
   */
  magicImportUseHaAgent: boolean;
  /**
   * AI Task entity that reads photos and scanned PDFs. Empty until a parent
   * picks an ai_task entity. Pasted text and text PDFs do not use it.
   */
  magicImportAiTaskEntity: string;
  /** Dims the display on a local-time schedule. Off leaves the screen unchanged. */
  nightModeEnabled: boolean;
  /** Local time (HH:mm) when night mode begins. A later start crosses midnight. */
  nightModeStart: string;
  /** Local time (HH:mm) when night mode ends. The end minute is not included. */
  nightModeEnd: string;
  /** schedule follows the clock. on forces night mode. off keeps it off while the feature stays enabled. */
  nightModeOverride: 'schedule' | 'on' | 'off';
  /** Screen brightness while night mode is dimmed, as a percent. */
  nightModeBrightness: number;
  /** Replace the dashboard with a large clock until the screen is tapped. */
  nightModeClockOnly: boolean;

  // Chores
  choresEnabled: boolean;
  choresResetTime: string;  // "HH:mm"
  streakDays: number;
  currencySymbol: string;
  payoutSchedule: 'weekly' | 'monthly';

  // Display
  /** Soft chime on Kid Display when a task is finished. */
  kidSounds: boolean;
  /** How big the Kid Display celebration is. */
  kidCelebration: 'calm' | 'normal' | 'party';
  /**
   * Shared-screen personal focus (#422). When on, tapping a member on the
   * family dashboard opens their focused view without locking the device.
   */
  personalFocusEnabled: boolean;
  /**
   * Minutes of inactivity before a personal focus session returns to the
   * shared dashboard. 0 disables the idle return. Locked Kid Display is
   * unchanged.
   */
  personalFocusIdleMinutes: number;
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

const STORAGE_KEY = 'beacon-settings';

function buildDefaults(): BeaconSettings {
  const config = getConfig();

  return {
    familyName: config.family_name,
    saveConfigInBrowser: config.save_config_in_browser,
    defaultView: 'dashboard',
    timeFormat: '12h',
    weekStartsOn: 0,
    locale: 'en-US',

    themeId: config.theme,
    autoDarkMode: config.auto_dark_mode,
    darkModeStart: '19:00',
    darkModeEnd: '06:00',
    fontScale: 'normal',
    headingFont: DEFAULT_HEADING_FONT,
    bodyFont: DEFAULT_BODY_FONT,
    backgroundImage: '',
    backgroundImagePortrait: '',
    backgroundImageStrength: 35,
    backgroundImageBlur: 0,
    sidebarPosition: 'left',
    hiddenTabs: [],

    defaultCalendarView: 'week',
    defaultCalendar: '',
    permanentlyHiddenCalendars: [],
    calendarViewFilterMigration: 0,
    guestHiddenCalendars: [],
    calendarColors: {},
    defaultEventDuration: 60,
    notificationMinutes: 10,

    weatherEntity: config.weather_entity,
    grocyEnabled: false,
    grocyExpiringEnabled: false,
    grocyMissingEnabled: false,
    anylistEnabled: false,
    mealieSkipDuplicates: false,
    hiddenMenuMealTypes: [],
    hiddenMealsPageMealTypes: [],
    mealTypeLabels: {},
    defaultGroceryList: '',
    groceryListIds: [],
    shoppingEntity: '',
    musicDefaultPlayer: '',
    photoDirectory: config.photo_directory,
    photoInterval: config.photo_interval,
    photoTransition: 'fade',
    showWeatherOnPhotos: false,
    homeSensorsEnabled: false,
    homeSensors: [],

    dashboardLayout: 'default',
    advancedDashboard: false,
    hideDashboardSidebar: false,
    dashboardEditAccess: 'open',

    screenSaverEnabled: true,
    screenSaverMode: config.screen_saver_mode,
    screenSaverPhotoFit: 'cover',
    screenSaverCameraEntity: '',
    screenSaverTiles: [],
    dimTimeout: 5,
    screenSaverTimeout: config.screen_saver_timeout,
    alwaysOnDisplay: false,
    showSeconds: false,
    kioskMode: false,
    kioskRevealGesture: true,
    guestPin: '',
    guestTimeoutHours: 4,
    voiceButton: true,
    magicImport: true,
    magicImportUseHaAgent: true,
    magicImportAiTaskEntity: '',
    nightModeEnabled: false,
    nightModeStart: '21:00',
    nightModeEnd: '06:30',
    nightModeOverride: 'schedule',
    nightModeBrightness: 30,
    nightModeClockOnly: false,

    choresEnabled: true,
    choresResetTime: '00:00',
    streakDays: 7,
    currencySymbol: '$',
    payoutSchedule: 'weekly',
    kidSounds: true,
    kidCelebration: 'normal',
    personalFocusEnabled: true,
    personalFocusIdleMinutes: 2,
  };
}

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

function assembleSettings(stored: Partial<BeaconSettings> | null | undefined): BeaconSettings {
  const defaults = buildDefaults();
  const configAllowsBrowserStorage = getConfig().save_config_in_browser;
  const source = stored ?? {};
  return withUnstoredDefaults(withNormalizedFonts({
    ...defaults,
    ...source,
    // The add-on configuration is authoritative: it can disable browser
    // storage, while the user preference can opt out when config allows it.
    saveConfigInBrowser: configAllowsBrowserStorage && (source.saveConfigInBrowser ?? true),
  }), source);
}

/** Server copy when the add-on has one; otherwise the browser cache. */
async function readStoredSettings(): Promise<Partial<BeaconSettings>> {
  const serverStored = await loadServerData<Partial<BeaconSettings>>(STORAGE_KEY);
  if (serverStored) return serverStored;
  if (!getConfig().save_config_in_browser) return {};
  return loadDataSync<Partial<BeaconSettings>>(STORAGE_KEY, {});
}

async function loadSettingsAsync(): Promise<BeaconSettings> {
  // Migrate the copy just read, not a local snapshot that could be saved
  // over a newer server document. The caller persists the result through
  // the normal settings save.
  const settings = assembleSettings(await readStoredSettings());
  return applyCalendarViewFilterMigration(settings, async () => {
    const latest = await loadServerData<Partial<BeaconSettings>>(STORAGE_KEY);
    return latest ? assembleSettings(latest) : null;
  });
}

/**
 * A saved true/false wins. When the key has never been stored, the add-on
 * shows the button and a standalone browser hides it.
 */
export function withVoiceButtonDefault(
  settings: BeaconSettings,
  stored: Partial<BeaconSettings> | null | undefined,
): BeaconSettings {
  if (stored && typeof stored.voiceButton === 'boolean') return settings;
  let addOn = false;
  try {
    addOn = isAddOn();
  } catch {
    addOn = false;
  }
  return { ...settings, voiceButton: addOn };
}

/**
 * A saved true/false wins. When the key has never been stored, the add-on
 * shows Import and a standalone browser hides it.
 */
export function withMagicImportDefault(
  settings: BeaconSettings,
  stored: Partial<BeaconSettings> | null | undefined,
): BeaconSettings {
  if (stored && typeof stored.magicImport === 'boolean') return settings;
  let addOn = false;
  try {
    addOn = isAddOn();
  } catch {
    addOn = false;
  }
  return { ...settings, magicImport: addOn };
}

function withHomeSensors(settings: BeaconSettings): BeaconSettings {
  const normalized = normalizeHomeSensorSettings(settings);
  return { ...settings, ...normalized };
}

function withUnstoredDefaults(
  settings: BeaconSettings,
  stored: Partial<BeaconSettings> | null | undefined,
): BeaconSettings {
  return withHomeSensors(withMagicImportDefault(withVoiceButtonDefault(settings, stored), stored));
}

function withNormalizedFonts(settings: BeaconSettings): BeaconSettings {
  return {
    ...settings,
    headingFont: normalizeFontSelection(settings.headingFont, DEFAULT_HEADING_FONT),
    bodyFont: normalizeFontSelection(settings.bodyFont, DEFAULT_BODY_FONT),
    defaultCalendarView: normalizeCalendarLayout(settings.defaultCalendarView),
    hiddenTabs: normalizeHiddenTabs(settings.hiddenTabs),
    screenSaverMode: normalizeScreenSaverMode(settings.screenSaverMode),
    dashboardEditAccess: normalizeDashboardEditAccess(settings.dashboardEditAccess),
    hiddenMenuMealTypes: normalizeHiddenMealTypes(settings.hiddenMenuMealTypes),
    hiddenMealsPageMealTypes: normalizeHiddenMealTypes(settings.hiddenMealsPageMealTypes),
    mealTypeLabels: normalizeMealTypeLabels(settings.mealTypeLabels),
    screenSaverPhotoFit: normalizeScreenSaverPhotoFit(settings.screenSaverPhotoFit),
    screenSaverCameraEntity: normalizeScreenSaverCameraEntity(settings.screenSaverCameraEntity),
    screenSaverTiles: normalizeScreenSaverTiles(settings.screenSaverTiles),
    personalFocusIdleMinutes: normalizePersonalFocusIdleMinutes(settings.personalFocusIdleMinutes),
    personalFocusEnabled: settings.personalFocusEnabled !== false,
    ...normalizeBackgroundImageSettings(settings),
  };
}

/** Last saved calendar layout, read synchronously so the first paint can match it. */
export function readStoredCalendarLayout(): CalendarLayout {
  const stored = loadDataSync<Partial<BeaconSettings>>(STORAGE_KEY, {});
  return normalizeCalendarLayout(stored.defaultCalendarView);
}

/** Coalesce keystrokes so the server receives the latest settings, not every character. */
export const SETTINGS_SAVE_DELAY_MS = 500;

function browserStorageEnabled(settings: BeaconSettings): boolean {
  return getConfig().save_config_in_browser && settings.saveConfigInBrowser;
}

function writeSettingsLocal(settings: BeaconSettings): void {
  if (!browserStorageEnabled(settings)) {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    return;
  }
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
}

function changedKeys(previous: BeaconSettings, next: BeaconSettings): Partial<BeaconSettings> {
  const patch: Partial<BeaconSettings> = {};
  (Object.keys(next) as (keyof BeaconSettings)[]).forEach((key) => {
    if (next[key] !== previous[key]) patch[key] = next[key] as never;
  });
  return patch;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

function initialSettings(): BeaconSettings {
  const defaults = buildDefaults();
  // The screenshot build writes fixtures before React starts. Read them on
  // the first paint so views don't flash the empty defaults.
  if (!isDemoMode()) return withUnstoredDefaults(defaults, null);
  const stored = loadDataSync<Partial<BeaconSettings>>(STORAGE_KEY, {});
  return withUnstoredDefaults(withNormalizedFonts({ ...defaults, ...stored }), stored);
}

export function useSettings() {
  const [settings, setSettingsState] = useState<BeaconSettings>(initialSettings);
  const [loaded, setLoaded] = useState(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const loadedRef = useRef(false);
  /** Bumped on every local edit. A refresh that started earlier must not replace it. */
  const revisionRef = useRef(0);
  /** Revision whose server write has finished. Differs from revisionRef while an edit is unsaved. */
  const ackedRef = useRef(0);
  const savesInFlightRef = useRef(0);
  /** Bumped when a queued server write finishes, so a GET that overlapped it is discarded. */
  const saveEpochRef = useRef(0);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const enqueueServerSave = useCallback((snapshot: BeaconSettings, revision: number) => {
    savesInFlightRef.current += 1;
    const run = saveQueueRef.current.then(async () => {
      try {
        if (revision !== revisionRef.current) return;
        await saveData(STORAGE_KEY, snapshot, { browserStorage: false, awaitServer: true });
        if (revision === revisionRef.current) ackedRef.current = revision;
      } finally {
        savesInFlightRef.current -= 1;
        saveEpochRef.current += 1;
      }
    });
    saveQueueRef.current = run.then(() => undefined, () => undefined);
  }, []);

  /**
   * Re-fetch settings from the server. The first read still wins over the
   * built-in defaults. A later read (tab visible again) is dropped when a
   * save is in flight, when this copy has unsaved edits, or when the GET
   * started before the latest save finished — otherwise it would put the
   * stale server copy back and the persist effect would write it again.
   */
  const refresh = useCallback(async () => {
    const revisionAtStart = revisionRef.current;
    const epochAtStart = saveEpochRef.current;
    const base = settingsRef.current;
    const serverSettings = await loadSettingsAsync();
    const editedDuringFetch = revisionRef.current !== revisionAtStart;
    const localNewer = revisionRef.current !== ackedRef.current;
    const saveOverlapped = savesInFlightRef.current > 0 || saveEpochRef.current !== epochAtStart;

    if (!loadedRef.current) {
      const patch = editedDuringFetch ? changedKeys(base, settingsRef.current) : {};
      loadedRef.current = true;
      setSettingsState({ ...serverSettings, ...patch });
      setLoaded(true);
      return;
    }

    if (editedDuringFetch || localNewer || saveOverlapped) {
      setLoaded(true);
      return;
    }
    setSettingsState(serverSettings);
    setLoaded(true);
  }, []);

  // Fetch from server on mount, update if server has newer data
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Re-fetch when the app becomes visible (mirror ha-entity-store pattern).
  // Hiding flushes a pending edit first, so a tablet that sleeps mid-keystroke
  // still writes the latest value before the next read.
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (!loadedRef.current || revisionRef.current === ackedRef.current) return;
        enqueueServerSave(settingsRef.current, revisionRef.current);
        return;
      }
      void refresh();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enqueueServerSave, refresh]);

  // Browser cache updates immediately. The server write is debounced and
  // queued so a slower older PUT cannot land after the latest one.
  useEffect(() => {
    if (!loaded) return;
    writeSettingsLocal(settings);
    if (revisionRef.current === ackedRef.current) return;
    const revision = revisionRef.current;
    const snapshot = settings;
    const timer = window.setTimeout(() => {
      enqueueServerSave(snapshot, revision);
    }, SETTINGS_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [settings, loaded, enqueueServerSave]);

  useEffect(() => {
    if (!loaded) return;
    publishChoreResetTime(settings.choresResetTime);
    publishChoreWeekStart(settings.weekStartsOn);
  }, [loaded, settings.choresResetTime, settings.weekStartsOn]);

  /** Update one or more settings fields. Changes apply immediately. */
  const updateSettings = useCallback(
    (patch: Partial<BeaconSettings>) => {
      revisionRef.current += 1;
      setSettingsState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  /** Reset all settings to defaults (merged with config.yaml values). */
  const resetSettings = useCallback(() => {
    revisionRef.current += 1;
    setSettingsState(withUnstoredDefaults(buildDefaults(), null));
  }, []);

  /** Export current settings as a JSON string. */
  const exportSettings = useCallback((): string => {
    return JSON.stringify(settings, null, 2);
  }, [settings]);

  /** Import settings from a JSON string. Invalid JSON is silently ignored. */
  const importSettings = useCallback((json: string) => {
    try {
      const parsed = JSON.parse(json);
      const defaults = buildDefaults();
      revisionRef.current += 1;
      setSettingsState(withUnstoredDefaults(withNormalizedFonts({ ...defaults, ...parsed }), parsed));
    } catch {
      // invalid JSON — do nothing
    }
  }, []);

  /** Clear all Beacon data from localStorage. */
  const clearLocalStorage = useCallback(() => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith('beacon')) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
  }, []);

  const defaults = useMemo(() => buildDefaults(), []);

  return {
    settings,
    /** False until the first server/cache read finishes. */
    loaded,
    defaults,
    updateSettings,
    resetSettings,
    exportSettings,
    importSettings,
    clearLocalStorage,
    refresh,
  };
}
