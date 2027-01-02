import { useState, useCallback, useEffect, useRef } from 'react';
import { useTheme } from '../hooks/useTheme';
import {
  Settings as SettingsIcon,
  Palette,
  Users,
  CalendarDays,
  Plug,
  Monitor,
  ListChecks,
  Info,
  Smartphone,
  Mic,
  Check,
  Pencil,
  Trash2,
  ChevronLeft,
  UtensilsCrossed,
} from 'lucide-react';
import { MEAL_TYPES, type MealType } from '../types/meals';
import { AnyListClient } from '../api/anylist';
import { GroceryList } from '../types/grocery';
import { themes } from '../styles/themes';
import {
  FamilyMember,
  MEMBER_COLORS,
  AVATAR_CATEGORIES,
  Routine,
  normalizeKidDisplayStyle,
  type KidDisplayStyle,
} from '../types/family';
import { FocusBuddy } from './focus/FocusBuddy';
import { BUDDY_LABEL, KID_BUDDIES, normalizeKidBuddy, ROUTINE_TEMPLATES, type KidBuddyId } from './focus/kid-model';
import { KidTaskFields } from './focus/KidTaskFields';
import { downscaleKidPhoto, storeKidPhoto } from './focus/kid-photo';
import type { BeaconSettings } from '../hooks/useSettings';
import type { FontApplyStatus } from '../hooks/useAppliedFonts';
import { BackgroundImageSettings } from './BackgroundImageSettings';
import { FontSettings } from './FontSettings';
import { getConfig } from '../config';
import { isAddOn } from '../utils/ha-env';
import { HomeSensorsSettings } from './HomeSensorsSettings';
import { MealieIntegrationStatus } from './MealieIntegrationStatus';
import { buildFocusUrl } from '../focus';
import { useRoutines } from '../hooks/useRoutines';
import { resolveCalendarColor, CALENDAR_COLOR_PRESETS } from '../types';
import { useTranslation, type TranslationKey } from '../i18n';
import { demoSettingsSection } from '../demo/location';
import { ABOUT_LEGAL_LINKS } from '../about-links';
import { DailyResetTimeField } from './DailyResetTimeField';
import { FamilyNameField } from './FamilyNameField';
import { PhotoSourceSettings } from './PhotoSourceSettings';
import { cameraScreensaverAvailable } from '../api/ha-camera';
import {
  normalizeScreenSaverMode,
  screenSaverModeShowsCamera,
  screenSaverModeShowsPhotos,
} from '../display/screen-saver-mode';
import {
  SCREEN_SAVER_TILE_CAP,
  normalizeScreenSaverTiles,
} from '../display/screen-saver-tiles';
import { EntityPicker } from './cards/EntityPicker';
import { PRIVILEGE_DOMAINS } from '../api/chore-privileges';
import { guestPinProblem } from '../display/guest-mode';
import { familyPinConfigured, normalizePin } from '../display/hidden-gesture';
import { verifyFamilyPin } from '../api/verify-pin';
import { IntercomSettings } from './IntercomSettings';
import { PairedDevicesSettings } from './PairedDevicesSettings';
import type { DeviceCalendarControls } from '../hooks/useDeviceCalendars';
import type { DirectCalendarControls } from '../hooks/useDirectCalendars';
import { OnDeviceSettings, type OnDeviceIcsControls } from './OnDeviceSettings';
import { NAV_ITEMS as SIDEBAR_TABS } from './Sidebar';
import { VoiceSetupSettings } from './VoiceSetupSettings';
import { holdToTalkAvailable } from '../voice/assist';
import { isOnDeviceSettingsSectionHidden } from '../on-device/gating';
import { clearOnDeviceGuestPin, setOnDeviceGuestPin } from '../on-device/pins';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SettingsSection =
  | 'general'
  | 'appearance'
  | 'family'
  | 'calendar'
  | 'integrations'
  | 'display'
  | 'voice'
  | 'devices'
  | 'chores'
  | 'meals'
  | 'about';

interface SettingsViewProps {
  settings: BeaconSettings;
  onUpdateSettings: (patch: Partial<BeaconSettings>) => void;
  onResetSettings: () => void;
  onExportSettings: () => string;
  onImportSettings: (json: string) => void;
  onClearLocalStorage: () => void;
  fontStatus: FontApplyStatus;
  // Family
  members: FamilyMember[];
  onAddMember: (member: Omit<FamilyMember, 'id'>) => void | Promise<void>;
  onUpdateMember: (id: string, data: Partial<Omit<FamilyMember, 'id'>>) => void | Promise<void>;
  onRemoveMember: (id: string) => void | Promise<void>;
  // HA connection
  connected: boolean;
  /** Settings label for Home Assistant: Connected / Not configured / Not reachable / Disconnected. */
  haStatus?: 'connected' | 'disconnected' | 'not_configured' | 'not_reachable';
  haUrl: string;
  /** Set when this device is paired to a Beacon add-on. Empty otherwise. */
  addonUrl?: string;
  onDisconnectAddon?: () => void;
  /** Runtime Try Demo / screenshot demo — About shows Exit demo. */
  demoMode?: boolean;
  /** On-device standalone mode — no HA / Beacon server. */
  onDeviceMode?: boolean;
  /** ICS feed controls when on-device mode is active. */
  icsFeeds?: OnDeviceIcsControls;
  /** Device OS calendar controls when on-device mode is active on native. */
  deviceCalendars?: DeviceCalendarControls;
  directCalendars?: DirectCalendarControls;
  /** Native shell paired to Beacon. Omitted in the browser and in direct Home Assistant mode. */
  remoteUi?: {
    enabled: boolean;
    usingBundledThisLaunch: boolean;
    /** Paired origin is http, so the shell stays on the built-in secure page. */
    insecurePairing?: boolean;
    /** Held off until the paired page has the native bridge. */
    paused?: boolean;
    onChange: (enabled: boolean) => void;
  };
  // Calendars
  calendars: Array<{ id: string; name: string; color?: string }>;
  // Kid Display
  onEnterFocusMode: (memberId: string) => void;
  /** Jump to this settings section (e.g. first-run checklist). */
  focusSection?: SettingsSection | null;
}

// ---------------------------------------------------------------------------
// Nav items
// ---------------------------------------------------------------------------

const NAV_ITEMS: Array<{ id: SettingsSection; labelKey: TranslationKey; icon: React.ReactNode }> = [
  { id: 'general', labelKey: 'settings.nav.general', icon: <SettingsIcon size={18} /> },
  { id: 'appearance', labelKey: 'settings.nav.appearance', icon: <Palette size={18} /> },
  { id: 'family', labelKey: 'settings.nav.family', icon: <Users size={18} /> },
  { id: 'calendar', labelKey: 'settings.nav.calendar', icon: <CalendarDays size={18} /> },
  { id: 'integrations', labelKey: 'settings.nav.integrations', icon: <Plug size={18} /> },
  { id: 'display', labelKey: 'settings.nav.display', icon: <Monitor size={18} /> },
  { id: 'voice', labelKey: 'settings.nav.voice', icon: <Mic size={18} /> },
  { id: 'devices', labelKey: 'settings.nav.devices', icon: <Smartphone size={18} /> },
  { id: 'chores', labelKey: 'settings.nav.chores', icon: <ListChecks size={18} /> },
  { id: 'meals', labelKey: 'settings.nav.meals', icon: <UtensilsCrossed size={18} /> },
  { id: 'about', labelKey: 'settings.nav.about', icon: <Info size={18} /> },
];

// ---------------------------------------------------------------------------
// Reusable sub-components
// ---------------------------------------------------------------------------

function Toggle({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <label className="settings-toggle">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="settings-toggle-track" />
      <span className="settings-toggle-thumb" />
    </label>
  );
}

function KidDisplayStyleControl({
  value,
  name,
  onChange,
}: {
  value: KidDisplayStyle;
  name: string;
  onChange: (style: KidDisplayStyle) => void;
}) {
  const { t } = useTranslation();
  const options: Array<{ value: KidDisplayStyle; label: string }> = [
    { value: 'younger', label: t('settings.family.kidDisplayYounger') },
    { value: 'older', label: t('settings.family.kidDisplayOlder') },
  ];
  return (
    <div
      className="settings-segment"
      role="group"
      aria-label={t('settings.family.kidDisplayStyleFor', { name })}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={`settings-segment-btn ${value === opt.value ? 'settings-segment-btn--active' : ''}`}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function Segment<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="settings-segment">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={`settings-segment-btn ${value === opt.value ? 'settings-segment-btn--active' : ''}`}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function Slider({
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="settings-slider-wrapper">
      <input
        type="range"
        className="settings-slider"
        value={value}
        min={min}
        max={max}
        step={step ?? 1}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="settings-slider-value">
        {value}{unit ?? ''}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Family member edit form (embedded)
// ---------------------------------------------------------------------------

interface MemberForm {
  name: string;
  avatar: string;
  color: string;
  role: 'parent' | 'child';
  /** Digits typed for a new PIN. Never the stored PIN. */
  pin: string;
  /** keep leaves the hash alone. edit sets a PIN. clear removes it. */
  pinMode: 'keep' | 'edit' | 'clear';
  privilegeEntityId: string;
  calendar_entity: string;
  additional_calendar_entities: string[];
  kidDisplayStyle: KidDisplayStyle;
  kidNowNext: boolean;
  kidReadAloud: boolean;
  kidMakeItMine: boolean;
  kidCalendarScope: 'mine' | 'all';
  kidBuddy: KidBuddyId;
  kidSavingsName: string;
  kidSavingsAmount: string;
  kidSavingsImage: string;
}

const EMPTY_FORM: MemberForm = {
  name: '',
  avatar: '🧑',
  color: MEMBER_COLORS[0],
  role: 'child',
  pin: '',
  pinMode: 'edit',
  privilegeEntityId: '',
  calendar_entity: '',
  additional_calendar_entities: [],
  kidDisplayStyle: 'younger',
  kidNowNext: true,
  kidReadAloud: false,
  kidMakeItMine: true,
  kidCalendarScope: 'mine',
  kidBuddy: 'beam',
  kidSavingsName: '',
  kidSavingsAmount: '',
  kidSavingsImage: '',
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function SettingsView({
  settings,
  onUpdateSettings,
  onResetSettings,
  onExportSettings,
  onImportSettings,
  onClearLocalStorage,
  fontStatus,
  members,
  onAddMember,
  onUpdateMember,
  onRemoveMember,
  connected,
  haStatus = 'disconnected',
  haUrl,
  addonUrl = '',
  onDisconnectAddon,
  demoMode = false,
  onDeviceMode = false,
  icsFeeds,
  deviceCalendars,
  directCalendars,
  remoteUi,
  calendars,
  onEnterFocusMode,
  focusSection = null,
}: SettingsViewProps) {
  const { t } = useTranslation();
  const cameraOffered = cameraScreensaverAvailable() && !onDeviceMode && haStatus !== 'not_configured';
  const tilesOffered = !onDeviceMode && haStatus !== 'not_configured';
  const screenSaverMode = normalizeScreenSaverMode(settings.screenSaverMode);
  const displayedScreenSaverMode = !cameraOffered && screenSaverModeShowsCamera(screenSaverMode)
    ? 'clock'
    : screenSaverMode;
  const { setTheme: applyTheme } = useTheme();
  const [activeSection, setActiveSection] = useState<SettingsSection>(() => demoSettingsSection('general'));
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !isOnDeviceSettingsSectionHidden(onDeviceMode, item.id),
  );
  const [editingMember, setEditingMember] = useState<string | null>(null);
  const [memberForm, setMemberForm] = useState<MemberForm>(EMPTY_FORM);
  const [memberFormMode, setMemberFormMode] = useState<'list' | 'add' | 'edit'>('list');
  const [savingMember, setSavingMember] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [kidDisplayMemberId, setKidDisplayMemberId] = useState('');
  const [copiedFocusUrl, setCopiedFocusUrl] = useState(false);
  const [colorEditId, setColorEditId] = useState<string | null>(null);
  const [guestPinDraft, setGuestPinDraft] = useState(settings.guestPin);
  const [guestPinError, setGuestPinError] = useState<string | null>(null);
  const [memberPinError, setMemberPinError] = useState<string | null>(null);
  const guestPinRequest = useRef(0);

  useEffect(() => {
    setGuestPinDraft(settings.guestPin);
  }, [settings.guestPin]);

  useEffect(() => {
    if (focusSection) setActiveSection(focusSection);
  }, [focusSection]);

  // ---- Routine editor state ----
  const routinesApi = useRoutines();
  const [routinesFor, setRoutinesFor] = useState<FamilyMember | null>(null);
  const [routineForm, setRoutineForm] = useState<{
    id: string | null;
    name: string;
    time_of_day: Routine['time_of_day'];
    tasks: { id: string | null; name: string; icon: string; photo: string; dueBy: string }[];
  } | null>(null);
  const [confirmDeleteRoutine, setConfirmDeleteRoutine] = useState<string | null>(null);

  const genTaskId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const handleSaveRoutine = useCallback(async () => {
    if (!routineForm || !routinesFor) return;
    const name = routineForm.name.trim();
    const tasks = routineForm.tasks
      .map((t) => ({ ...t, name: t.name.trim() }))
      .filter((t) => t.name.length > 0)
      .map((task, i) => ({
        id: task.id ?? genTaskId(),
        name: task.name,
        order: i,
        icon: task.icon || undefined,
        photo: task.photo || undefined,
        dueBy: task.dueBy || undefined,
      }));
    if (!name || tasks.length === 0) return;
    if (routineForm.id) {
      await routinesApi.updateRoutine(routineForm.id, {
        name,
        time_of_day: routineForm.time_of_day,
        tasks,
      });
    } else {
      await routinesApi.addRoutine({
        name,
        member_id: routinesFor.id,
        time_of_day: routineForm.time_of_day,
        tasks,
      });
    }
    setRoutineForm(null);
  }, [routineForm, routinesFor, routinesApi]);

  // ---- Fetch todo lists for grocery default dropdown ----
  const [todoLists, setTodoLists] = useState<GroceryList[]>([]);
  useEffect(() => {
    if (!connected) return;
    const client = new AnyListClient();
    client.getLists().then(setTodoLists).catch(() => {});
  }, [connected]);

  // ---- Family member handlers ----
  const handleStartAdd = useCallback(() => {
    setMemberPinError(null);
    setConfirmDelete(null);
    setMemberForm(EMPTY_FORM);
    setEditingMember(null);
    setMemberFormMode('add');
  }, []);

  const handleStartEdit = useCallback((member: FamilyMember) => {
    setMemberPinError(null);
    setConfirmDelete(null);
    setMemberForm({
      name: member.name,
      avatar: member.avatar,
      color: member.color,
      role: member.role,
      pin: '',
      pinMode: familyPinConfigured([member]) ? 'keep' : 'edit',
      privilegeEntityId: member.privilegeEntityId ?? '',
      calendar_entity: member.calendar_entity ?? '',
      additional_calendar_entities: member.additional_calendar_entities ?? [],
      kidDisplayStyle: normalizeKidDisplayStyle(member.kidDisplayStyle),
      kidNowNext: member.kidNowNext !== false,
      kidReadAloud: member.kidReadAloud === true,
      kidMakeItMine: member.kidMakeItMine !== false,
      kidCalendarScope: member.kidCalendarScope === 'all' ? 'all' : 'mine',
      kidBuddy: normalizeKidBuddy(member.kidBuddy),
      kidSavingsName: member.kidSavingsGoal?.name ?? '',
      kidSavingsAmount: member.kidSavingsGoal ? (member.kidSavingsGoal.amount_cents / 100).toFixed(2) : '',
      kidSavingsImage: member.kidSavingsGoal?.image ?? '',
    });
    setEditingMember(member.id);
    setMemberFormMode('edit');
  }, []);

  const handleSaveMember = useCallback(async () => {
    if (!memberForm.name.trim() || savingMember) return;
    let pinUpdate: string | null | undefined;
    if (memberForm.pinMode === 'keep') pinUpdate = undefined;
    else if (memberForm.pin) pinUpdate = memberForm.pin;
    else if (memberForm.pinMode === 'clear') pinUpdate = null;
    else pinUpdate = undefined;
    const guestDigits = normalizePin(settings.guestPin);
    if (typeof pinUpdate === 'string' && guestDigits && normalizePin(pinUpdate) === guestDigits) {
      setMemberPinError(t('settings.family.pinMatchesGuest'));
      return;
    }
    if (typeof pinUpdate === 'string' && onDeviceMode) {
      const { onDeviceGuestPinMatches } = await import('../on-device/pins');
      if (await onDeviceGuestPinMatches(pinUpdate)) {
        setMemberPinError(t('settings.family.pinMatchesGuest'));
        return;
      }
    }
    setMemberPinError(null);
    setSavingMember(true);
    const data: Omit<FamilyMember, 'id'> = {
      name: memberForm.name.trim(),
      avatar: memberForm.avatar,
      color: memberForm.color,
      role: memberForm.role,
      privilegeEntityId: memberForm.role === 'child' && memberForm.privilegeEntityId
        ? memberForm.privilegeEntityId
        : undefined,
      calendar_entity: memberForm.calendar_entity || undefined,
      additional_calendar_entities: memberForm.additional_calendar_entities.length > 0
        ? memberForm.additional_calendar_entities
        : undefined,
      kidDisplayStyle: memberForm.kidDisplayStyle,
      kidNowNext: memberForm.kidNowNext,
      kidReadAloud: memberForm.kidReadAloud,
      kidMakeItMine: memberForm.kidMakeItMine,
      kidCalendarScope: memberForm.kidCalendarScope,
      kidBuddy: memberForm.kidBuddy,
      kidSavingsGoal: memberForm.kidSavingsName.trim() && Number(memberForm.kidSavingsAmount) > 0
        ? {
          name: memberForm.kidSavingsName.trim(),
          amount_cents: Math.round(Number(memberForm.kidSavingsAmount) * 100),
          image: memberForm.kidSavingsImage || undefined,
        }
        : undefined,
    };
    if (pinUpdate !== undefined) data.pin = pinUpdate;
    try {
      if (memberFormMode === 'edit' && editingMember) {
        await onUpdateMember(editingMember, data);
      } else {
        await onAddMember(data);
      }
      setMemberFormMode('list');
      setMemberForm(EMPTY_FORM);
      setEditingMember(null);
      setConfirmDelete(null);
    } finally {
      setSavingMember(false);
    }
  }, [memberForm, memberFormMode, editingMember, onAddMember, onUpdateMember, savingMember, settings.guestPin, onDeviceMode, t]);

  const handleDeleteMember = useCallback(
    (id: string) => {
      if (confirmDelete === id) {
        void onRemoveMember(id);
        setConfirmDelete(null);
      } else {
        // Stay on "Sure?" until confirmed or another action clears it.
        // A 3s timeout was too short on wall tablets.
        setConfirmDelete(id);
      }
    },
    [confirmDelete, onRemoveMember],
  );

  const handleCancelMemberForm = useCallback(() => {
    setMemberFormMode('list');
    setMemberForm(EMPTY_FORM);
    setEditingMember(null);
    setSavingMember(false);
    setConfirmDelete(null);
  }, []);

  const haStatusLabel = (): TranslationKey => {
    if (haStatus === 'not_configured') return 'settings.integrations.notConfigured';
    if (haStatus === 'not_reachable') return 'settings.integrations.notReachable';
    if (haStatus === 'connected' || connected) return 'settings.integrations.connected';
    return 'settings.integrations.disconnected';
  };
  const haStatusConnected = haStatus === 'connected' || (haStatus === 'disconnected' && connected);

  // ---- Export/Import ----
  const handleExport = useCallback(() => {
    const json = onExportSettings();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'beacon-settings.json';
    a.click();
    URL.revokeObjectURL(url);
  }, [onExportSettings]);

  const handleImport = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          onImportSettings(reader.result);
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }, [onImportSettings]);

  // ---- Theme entries ----
  const themeEntries = [
    {
      id: 'auto',
      name: t('settings.appearance.themeAuto'),
      colors: ['#faf9f6', '#0f172a', '#3b82f6'],
    },
    ...themes.map((t) => ({
      id: t.id,
      name: t.name,
      colors: [t.colors.background, t.colors.surface, t.colors.accent],
    })),
  ];

  // ---- Render sections ----
  const renderSection = () => {
    switch (activeSection) {
      case 'general':
        return renderGeneral();
      case 'appearance':
        return renderAppearance();
      case 'family':
        return renderFamily();
      case 'calendar':
        return renderCalendar();
      case 'integrations':
        return onDeviceMode
          ? (
            <OnDeviceSettings
              ics={icsFeeds}
              deviceCalendars={deviceCalendars}
              directCalendars={directCalendars}
              onConnectServer={onDisconnectAddon}
            />
          )
          : renderIntegrations();
      case 'display':
        return renderDisplay();
      case 'voice':
        return onDeviceMode ? null : <VoiceSetupSettings />;
      case 'devices':
        return onDeviceMode ? null : (
          <>
            <PairedDevicesSettings />
            <IntercomSettings />
          </>
        );
      case 'chores':
        return renderChores();
      case 'meals':
        return renderMeals();
      case 'about':
        return renderAbout();
    }
  };

  // ==== GENERAL ====
  const renderGeneral = () => (
    <>
      <h2 className="settings-section-title">{t('settings.general.title')}</h2>
      <p className="settings-section-desc">{t('settings.general.desc')}</p>

      <div className="settings-group">
        <FamilyNameField
          value={settings.familyName}
          onChange={(familyName) => onUpdateSettings({ familyName })}
        />
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.general.defaultViewLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.general.defaultViewSublabel')}</div>
          </div>
          <select
            className="form-select"
            value={settings.defaultView}
            onChange={(e) => onUpdateSettings({ defaultView: e.target.value as BeaconSettings['defaultView'] })}
            style={{ maxWidth: 180 }}
          >
            <option value="dashboard">{t('nav.dashboard')}</option>
            <option value="calendar">{t('nav.calendar')}</option>
            <option value="grocery">{t('nav.grocery')}</option>
            <option value="tasks">{t('nav.tasks')}</option>
            <option value="music">{t('nav.music')}</option>
            <option value="photos">{t('nav.photos')}</option>
          </select>
        </div>
        <div className="settings-row">
          <div className="settings-row-label">{t('settings.general.timeFormatLabel')}</div>
          <Segment
            value={settings.timeFormat}
            options={[
              { value: '12h', label: '12h' },
              { value: '24h', label: '24h' },
            ]}
            onChange={(v) => onUpdateSettings({ timeFormat: v })}
          />
        </div>
        <div className="settings-row">
          <div className="settings-row-label">{t('settings.general.weekStartsOnLabel')}</div>
          <Segment
            value={String(settings.weekStartsOn) as '0' | '1'}
            options={[
              { value: '0', label: t('settings.general.sunday') },
              { value: '1', label: t('settings.general.monday') },
            ]}
            onChange={(v) => onUpdateSettings({ weekStartsOn: Number(v) as 0 | 1 })}
          />
        </div>
        <div className="settings-row">
          <div className="settings-row-label">{t('settings.general.languageLabel')}</div>
          <select
            className="settings-select"
            value={settings.locale}
            onChange={(e) => onUpdateSettings({ locale: e.target.value })}
          >
            <option value="en-US">English (US)</option>
            <option value="en-GB">English (UK)</option>
            <option value="es">Espa&#241;ol</option>
            <option value="fr">Fran&#231;ais</option>
            <option value="de">Deutsch</option>
            <option value="it">Italiano</option>
            <option value="pt">Portugu&#234;s</option>
            <option value="nl">Nederlands</option>
            <option value="ja">日本語</option>
            <option value="ko">한국어</option>
          </select>
        </div>
        {isAddOn() && (
          <div className="settings-row">
            <div>
              <div className="settings-row-label">Save Configuration in Browser</div>
              <div className="settings-row-sublabel">
                {getConfig().save_config_in_browser
                  ? 'Keep a local browser copy; Home Assistant remains the shared source.'
                  : 'Disabled by the Home Assistant add-on configuration.'}
              </div>
            </div>
            <Toggle
              checked={settings.saveConfigInBrowser}
              disabled={!getConfig().save_config_in_browser}
              onChange={(v) => onUpdateSettings({ saveConfigInBrowser: v })}
            />
          </div>
        )}
      </div>

      <h2 className="settings-section-title" style={{ marginTop: 32 }}>{t('settings.general.dashboardLayoutTitle')}</h2>
      <p className="settings-section-desc">{t('settings.general.dashboardLayoutDesc')}</p>
      <div className="settings-group">
        <div className="settings-row" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="settings-row-label">{t('settings.general.layoutLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.general.layoutSublabel')}</div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {([
              { id: 'default', label: t('settings.general.layoutFamilyLabel'), desc: t('settings.general.layoutFamilyDesc') },
              { id: 'classic', label: t('settings.general.layoutClassicLabel'), desc: t('settings.general.layoutClassicDesc') },
              { id: 'compact', label: t('settings.general.layoutCompactLabel'), desc: t('settings.general.layoutCompactDesc') },
            ] as const).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateSettings({ dashboardLayout: preset.id })}
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: settings.dashboardLayout === preset.id
                    ? '2px solid var(--accent)'
                    : '1px solid var(--border)',
                  background: settings.dashboardLayout === preset.id
                    ? 'var(--bg-today)'
                    : 'var(--bg-surface)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  minWidth: 100,
                  transition: 'all 150ms ease',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                  {preset.label}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  {preset.desc}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );

  // ==== APPEARANCE ====
  const renderAppearance = () => (
    <>
      <h2 className="settings-section-title">{t('settings.appearance.title')}</h2>
      <p className="settings-section-desc">{t('settings.appearance.desc')}</p>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.appearance.themeTitle')}</div>
        <div className="settings-theme-grid">
          {themeEntries.map((entry) => {
            const isActive = entry.id === settings.themeId;
            return (
              <button
                key={entry.id}
                type="button"
                className={`settings-theme-card ${isActive ? 'settings-theme-card--active' : ''}`}
                onClick={() => { onUpdateSettings({ themeId: entry.id }); applyTheme(entry.id); }}
              >
                <div className="settings-theme-preview">
                  {entry.colors.map((color, i) => (
                    <div
                      key={i}
                      className="settings-theme-swatch"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
                <div className="settings-theme-name">{entry.name}</div>
                {isActive && (
                  <div className="settings-theme-check">
                    <Check size={12} strokeWidth={3} />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.appearance.autoDarkModeLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.appearance.autoDarkModeSublabel')}</div>
          </div>
          <Toggle
            checked={settings.autoDarkMode}
            onChange={(v) => onUpdateSettings({ autoDarkMode: v })}
          />
        </div>
        {settings.autoDarkMode && (
          <>
            <div className="settings-row">
              <div className="settings-row-label">{t('settings.appearance.darkModeStartLabel')}</div>
              <input
                type="time"
                className="settings-time-input"
                value={settings.darkModeStart}
                onChange={(e) => onUpdateSettings({ darkModeStart: e.target.value })}
              />
            </div>
            <div className="settings-row">
              <div className="settings-row-label">{t('settings.appearance.darkModeEndLabel')}</div>
              <input
                type="time"
                className="settings-time-input"
                value={settings.darkModeEnd}
                onChange={(e) => onUpdateSettings({ darkModeEnd: e.target.value })}
              />
            </div>
          </>
        )}
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.appearance.fontSizeLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.appearance.fontSizeSublabel')}</div>
          </div>
          <Segment
            value={settings.fontScale}
            options={[
              { value: 'normal', label: t('settings.appearance.fontNormal') },
              { value: 'large', label: t('settings.appearance.fontLarge') },
              { value: 'extra-large', label: t('settings.appearance.fontXL') },
            ]}
            onChange={(v) => onUpdateSettings({ fontScale: v })}
          />
        </div>
        <div className="settings-row">
          <div className="settings-row-label">{t('settings.appearance.sidebarPositionLabel')}</div>
          <Segment
            value={settings.sidebarPosition}
            options={[
              { value: 'left', label: t('settings.appearance.left') },
              { value: 'right', label: t('settings.appearance.right') },
              { value: 'bottom', label: t('settings.appearance.bottom') },
            ]}
            onChange={(v) => onUpdateSettings({ sidebarPosition: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.appearance.hideSidebarLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.appearance.hideSidebarSublabel')}</div>
          </div>
          <Toggle
            checked={settings.hideDashboardSidebar}
            onChange={(v) => onUpdateSettings({ hideDashboardSidebar: v })}
          />
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.appearance.sidebarTabsTitle')}</div>
        <p className="settings-tabs-desc">{t('settings.appearance.sidebarTabsDesc')}</p>
        {SIDEBAR_TABS.map((item) => {
          const shown = !settings.hiddenTabs.includes(item.id);
          const lastShown = shown && settings.hiddenTabs.length >= SIDEBAR_TABS.length - 1;
          return (
            <div key={item.id} className="settings-row">
              <div className="settings-row-label settings-tab-label">
                {item.icon}
                <span>{t(item.labelKey)}</span>
              </div>
              <Toggle
                checked={shown}
                disabled={lastShown}
                onChange={(show) => {
                  const next = settings.hiddenTabs.filter((id) => id !== item.id);
                  if (!show) next.push(item.id);
                  onUpdateSettings({ hiddenTabs: next });
                }}
              />
            </div>
          );
        })}
      </div>

      <FontSettings
        headingFont={settings.headingFont}
        bodyFont={settings.bodyFont}
        status={fontStatus}
        onUpdate={onUpdateSettings}
      />

      <BackgroundImageSettings
        backgroundImage={settings.backgroundImage}
        backgroundImagePortrait={settings.backgroundImagePortrait}
        backgroundImageStrength={settings.backgroundImageStrength}
        backgroundImageBlur={settings.backgroundImageBlur}
        onUpdate={onUpdateSettings}
      />

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.appearance.advancedDashboardLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.appearance.advancedDashboardSublabel')}</div>
          </div>
          <Toggle
            checked={settings.advancedDashboard}
            onChange={(v) => onUpdateSettings({ advancedDashboard: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.appearance.dashboardEditAccessLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.appearance.dashboardEditAccessSublabel')}</div>
          </div>
          <Segment
            value={settings.dashboardEditAccess}
            options={[
              { value: 'open', label: t('settings.appearance.dashboardEditAccessOpen') },
              { value: 'pin', label: t('settings.appearance.dashboardEditAccessPin') },
              { value: 'hidden', label: t('settings.appearance.dashboardEditAccessHidden') },
            ]}
            onChange={(v) => onUpdateSettings({ dashboardEditAccess: v })}
          />
        </div>
      </div>
    </>
  );

  // ==== FAMILY ====
  const renderFamily = () => {
    if (routinesFor) {
      const memberRoutines = routinesApi.routines.filter((r) => r.member_id === routinesFor.id);
      return (
        <>
          <h2 className="settings-section-title">
            {routinesFor.avatar} {routinesFor.name} {t('settings.family.routinesTitleSuffix')}
          </h2>
          <p className="settings-section-desc">
            {t('settings.family.routinesDesc')}
          </p>
          <div className="settings-group">
            <div style={{ padding: '12px 20px 4px' }}>
              <button
                type="button"
                className="settings-btn"
                onClick={() => {
                  setRoutinesFor(null);
                  setRoutineForm(null);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginBottom: 12 }}
              >
                <ChevronLeft size={16} /> {t('common.back')}
              </button>
            </div>
            {routineForm === null ? (
              <>
                <div className="settings-fm-list">
                  {memberRoutines.length === 0 && (
                    <div className="settings-fm-empty">
                      {t('settings.family.routinesEmpty')}
                    </div>
                  )}
                  {memberRoutines.map((routine) => (
                    <div key={routine.id} className="settings-fm-card">
                      <div className="settings-fm-info">
                        <div className="settings-fm-name">{routine.name}</div>
                        <div className="settings-fm-role settings-fm-role--meta">
                          <span>{routine.time_of_day}</span>
                          <span>{t(
                            routine.tasks.length === 1
                              ? 'settings.family.routineTaskCountSingular'
                              : 'settings.family.routineTaskCountPlural',
                            { n: routine.tasks.length },
                          )}</span>
                        </div>
                      </div>
                      <div className="settings-fm-actions">
                        <button
                          type="button"
                          className="settings-fm-btn"
                          onClick={() =>
                            setRoutineForm({
                              id: routine.id,
                              name: routine.name,
                              time_of_day: routine.time_of_day,
                              tasks: [...routine.tasks]
                                .sort((a, b) => a.order - b.order)
                                .map((task) => ({
                                  id: task.id,
                                  name: task.name,
                                  icon: task.icon ?? '',
                                  photo: task.photo ?? '',
                                  dueBy: task.dueBy ?? '',
                                })),
                            })
                          }
                          aria-label={t('settings.family.editRoutine', { name: routine.name })}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          className="settings-fm-btn settings-fm-btn--danger"
                          onClick={() => {
                            if (confirmDeleteRoutine === routine.id) {
                              routinesApi.removeRoutine(routine.id);
                              setConfirmDeleteRoutine(null);
                            } else {
                              setConfirmDeleteRoutine(routine.id);
                              setTimeout(() => setConfirmDeleteRoutine(null), 3000);
                            }
                          }}
                          aria-label={t('settings.family.deleteRoutine', { name: routine.name })}
                        >
                          {confirmDeleteRoutine === routine.id ? (
                            <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#ef4444' }}>{t('common.sure')}</span>
                          ) : (
                            <Trash2 size={16} />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ padding: '8px 20px 16px' }}>
                  <button
                    type="button"
                    className="settings-btn settings-btn--primary"
                    onClick={() =>
                      setRoutineForm({
                        id: null,
                        name: '',
                        time_of_day: 'morning',
                        tasks: [{ id: null, name: '', icon: '', photo: '', dueBy: '' }],
                      })
                    }
                  >
                    {t('settings.family.addRoutine')}
                  </button>
                </div>
              </>
            ) : (
              <>
                {routineForm.id === null && (
                  <div className="settings-row" style={{ alignItems: 'flex-start' }}>
                    <div className="settings-row-label">{t('settings.family.routineTemplates')}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {ROUTINE_TEMPLATES.map((template) => (
                        <button
                          key={template.id}
                          type="button"
                          className="settings-btn"
                          onClick={() => setRoutineForm({
                            id: null,
                            name: t(template.nameKey),
                            time_of_day: template.time_of_day,
                            tasks: template.tasks.map((task) => ({
                              id: null,
                              name: t(task.nameKey),
                              icon: task.icon,
                              photo: '',
                              dueBy: '',
                            })),
                          })}
                        >
                          {t(template.nameKey)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="settings-row">
                  <div className="settings-row-label">{t('settings.family.routineNameLabel')}</div>
                  <input
                    type="text"
                    className="settings-input"
                    value={routineForm.name}
                    onChange={(e) => setRoutineForm((f) => f && { ...f, name: e.target.value })}
                    placeholder={t('settings.family.routineNamePlaceholder')}
                    autoFocus
                  />
                </div>
                <div className="settings-row">
                  <div className="settings-row-label">{t('settings.family.timeOfDayLabel')}</div>
                  <Segment
                    value={routineForm.time_of_day}
                    options={[
                      { value: 'morning', label: t('settings.family.morning') },
                      { value: 'afternoon', label: t('settings.family.afternoon') },
                      { value: 'evening', label: t('settings.family.evening') },
                    ]}
                    onChange={(v) => setRoutineForm((f) => f && { ...f, time_of_day: v })}
                  />
                </div>
                <div className="settings-row" style={{ alignItems: 'flex-start' }}>
                  <div className="settings-row-label" style={{ paddingTop: 4 }}>{t('settings.family.tasksLabel')}</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, maxWidth: 340 }}>
                    {routineForm.tasks.map((task, i) => (
                      <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <input
                          type="text"
                          className="settings-input"
                          value={task.name}
                          placeholder={t('settings.family.taskPlaceholder', { n: i + 1 })}
                          onChange={(e) =>
                            setRoutineForm((f) => {
                              if (!f) return f;
                              const tasks = [...f.tasks];
                              tasks[i] = { ...tasks[i], name: e.target.value };
                              return { ...f, tasks };
                            })
                          }
                        />
                        <KidTaskFields
                          icon={task.icon}
                          photo={task.photo}
                          dueBy={task.dueBy}
                          onChange={(patch) => setRoutineForm((current) => {
                            if (!current) return current;
                            const tasks = [...current.tasks];
                            tasks[i] = { ...tasks[i], ...patch, icon: patch.icon ?? tasks[i].icon, photo: patch.photo ?? tasks[i].photo, dueBy: patch.dueBy ?? tasks[i].dueBy };
                            return { ...current, tasks };
                          })}
                        />
                        </div>
                        <button
                          type="button"
                          className="settings-fm-btn"
                          disabled={i === 0}
                          aria-label={t('settings.family.moveUp')}
                          onClick={() =>
                            setRoutineForm((f) => {
                              if (!f || i === 0) return f;
                              const tasks = [...f.tasks];
                              [tasks[i - 1], tasks[i]] = [tasks[i], tasks[i - 1]];
                              return { ...f, tasks };
                            })
                          }
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="settings-fm-btn"
                          disabled={i === routineForm.tasks.length - 1}
                          aria-label={t('settings.family.moveDown')}
                          onClick={() =>
                            setRoutineForm((f) => {
                              if (!f || i === f.tasks.length - 1) return f;
                              const tasks = [...f.tasks];
                              [tasks[i], tasks[i + 1]] = [tasks[i + 1], tasks[i]];
                              return { ...f, tasks };
                            })
                          }
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="settings-fm-btn settings-fm-btn--danger"
                          aria-label={t('settings.family.removeTask')}
                          onClick={() =>
                            setRoutineForm((f) => {
                              if (!f) return f;
                              return { ...f, tasks: f.tasks.filter((_, j) => j !== i) };
                            })
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="settings-btn"
                      style={{ alignSelf: 'flex-start' }}
                      onClick={() =>
                        setRoutineForm((f) => f && { ...f, tasks: [...f.tasks, { id: null, name: '', icon: '', photo: '', dueBy: '' }] })
                      }
                    >
                      {t('settings.family.addTask')}
                    </button>
                  </div>
                </div>
                <div style={{ padding: '12px 20px 16px', display: 'flex', gap: 8 }}>
                  <button type="button" className="settings-btn settings-btn--primary" onClick={handleSaveRoutine}>
                    {t('settings.family.saveRoutine')}
                  </button>
                  <button type="button" className="settings-btn" onClick={() => setRoutineForm(null)}>
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            )}
          </div>
        </>
      );
    }

    return (
    <>
      <h2 className="settings-section-title">{t('settings.family.title')}</h2>
      <p className="settings-section-desc">{t('settings.family.desc')}</p>

      {memberFormMode === 'list' ? (
        <div className="settings-group">
          <div className="settings-fm-list">
            {members.length === 0 && (
              <div className="settings-fm-empty">
                {t('settings.family.empty')}
              </div>
            )}
            {members.map((member) => (
              <div key={member.id} className="settings-fm-card">
                <div
                  className="settings-fm-avatar"
                  style={{
                    backgroundColor: member.color + '22',
                    border: `2px solid ${member.color}`,
                  }}
                >
                  {member.avatar}
                </div>
                <div className="settings-fm-info">
                  <div className="settings-fm-name">{member.name}</div>
                  <div className="settings-fm-role settings-fm-role--meta">
                    <span>{member.role === 'parent' ? t('settings.family.parent') : t('settings.family.child')}</span>
                    {familyPinConfigured([member]) ? (
                      <span className="settings-fm-pin-badge">{t('settings.family.pinSet')}</span>
                    ) : null}
                  </div>
                </div>
                <div className="settings-fm-actions">
                  {member.role === 'child' ? (
                    <div className="settings-fm-style">
                      <span className="settings-fm-style-label">{t('settings.family.kidDisplayStyleLabel')}</span>
                      <KidDisplayStyleControl
                        value={normalizeKidDisplayStyle(member.kidDisplayStyle)}
                        name={member.name}
                        onChange={(style) => {
                          if (style === normalizeKidDisplayStyle(member.kidDisplayStyle)) return;
                          void onUpdateMember(member.id, { kidDisplayStyle: style });
                        }}
                      />
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className="settings-fm-btn"
                    onClick={() => {
                      setConfirmDelete(null);
                      setRoutinesFor(member);
                    }}
                    aria-label={t('settings.family.routinesFor', { name: member.name })}
                  >
                    <ListChecks size={16} />
                  </button>
                  <button
                    type="button"
                    className="settings-fm-btn"
                    onClick={() => handleStartEdit(member)}
                    aria-label={t('settings.family.editMember', { name: member.name })}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    type="button"
                    className={`settings-fm-btn settings-fm-btn--danger`}
                    onClick={() => handleDeleteMember(member.id)}
                    aria-label={t('settings.family.deleteMember', { name: member.name })}
                  >
                    {confirmDelete === member.id ? (
                      <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#ef4444' }}>
                        {t('common.sure')}
                      </span>
                    ) : (
                      <Trash2 size={16} />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div style={{ padding: '8px 20px 16px' }}>
            <button
              type="button"
              className="settings-btn settings-btn--primary"
              onClick={handleStartAdd}
            >
              {t('settings.family.addMember')}
            </button>
          </div>
        </div>
      ) : (
        <div className="settings-group">
          <div style={{ padding: '12px 20px 4px' }}>
            <button
              type="button"
              className="settings-btn"
              onClick={handleCancelMemberForm}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginBottom: 12 }}
            >
              <ChevronLeft size={16} /> {t('common.back')}
            </button>
          </div>
          <div className="settings-row">
            <div className="settings-row-label">{t('settings.family.nameLabel')}</div>
            <input
              type="text"
              className="settings-input"
              value={memberForm.name}
              onChange={(e) => setMemberForm((f) => ({ ...f, name: e.target.value }))}
              placeholder={t('settings.family.namePlaceholder')}
              autoFocus
            />
          </div>
          <div className="settings-row">
            <div className="settings-row-label">{t('settings.family.roleLabel')}</div>
            <Segment
              value={memberForm.role}
              options={[
                { value: 'parent', label: t('settings.family.parent') },
                { value: 'child', label: t('settings.family.child') },
              ]}
              onChange={(v) => setMemberForm((f) => ({ ...f, role: v }))}
            />
          </div>
          {memberForm.role === 'child' ? (
            <div className="settings-row" style={{ alignItems: 'flex-start' }}>
              <div>
                <div className="settings-row-label">{t('settings.family.kidDisplayStyleLabel')}</div>
                <div className="settings-row-sublabel">{t('settings.family.kidDisplayStyleSublabel')}</div>
              </div>
              <KidDisplayStyleControl
                value={memberForm.kidDisplayStyle}
                name={memberForm.name.trim() || t('settings.family.namePlaceholder')}
                onChange={(style) => setMemberForm((f) => ({ ...f, kidDisplayStyle: style }))}
              />
            </div>
          ) : null}
          <div className="settings-row">
            <div>
              <div className="settings-row-label">{t('settings.family.kidNowNext')}</div>
              <div className="settings-row-sublabel">{t('settings.family.kidNowNextSublabel')}</div>
            </div>
            <Toggle checked={memberForm.kidNowNext} onChange={(value) => setMemberForm((form) => ({ ...form, kidNowNext: value }))} />
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row-label">{t('settings.family.kidReadAloud')}</div>
              <div className="settings-row-sublabel">{t('settings.family.kidReadAloudSublabel')}</div>
            </div>
            <Toggle checked={memberForm.kidReadAloud} onChange={(value) => setMemberForm((form) => ({ ...form, kidReadAloud: value }))} />
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row-label">{t('settings.family.kidMakeItMine')}</div>
              <div className="settings-row-sublabel">{t('settings.family.kidMakeItMineSublabel')}</div>
            </div>
            <Toggle checked={memberForm.kidMakeItMine} onChange={(value) => setMemberForm((form) => ({ ...form, kidMakeItMine: value }))} />
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row-label">{t('settings.family.kidCalendarScope')}</div>
            </div>
            <Segment
              value={memberForm.kidCalendarScope}
              options={[
                { value: 'mine', label: t('settings.family.kidCalendarMine') },
                { value: 'all', label: t('settings.family.kidCalendarAll') },
              ]}
              onChange={(value) => setMemberForm((form) => ({ ...form, kidCalendarScope: value }))}
            />
          </div>
          <div className="settings-row" style={{ alignItems: 'flex-start' }}>
            <div className="settings-row-label">{t('settings.family.kidBuddy')}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {KID_BUDDIES.map((buddy) => (
                <button
                  key={buddy}
                  type="button"
                  className="settings-btn settings-buddy-btn"
                  aria-pressed={memberForm.kidBuddy === buddy}
                  onClick={() => setMemberForm((form) => ({ ...form, kidBuddy: buddy }))}
                >
                  <FocusBuddy buddy={buddy} mood="idle" size={36} decorative />
                  {t(BUDDY_LABEL[buddy])}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row" style={{ alignItems: 'flex-start' }}>
            <div>
              <div className="settings-row-label">{t('settings.family.kidSavingsTitle')}</div>
              <div className="settings-row-sublabel">{t('settings.family.kidSavingsHint')}</div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input
                className="settings-input"
                value={memberForm.kidSavingsName}
                placeholder={t('settings.family.kidSavingsName')}
                onChange={(event) => setMemberForm((form) => ({ ...form, kidSavingsName: event.target.value }))}
              />
              <input
                className="settings-input"
                inputMode="decimal"
                value={memberForm.kidSavingsAmount}
                placeholder={t('settings.family.kidSavingsAmount')}
                onChange={(event) => setMemberForm((form) => ({ ...form, kidSavingsAmount: event.target.value }))}
              />
              <label className="form-field">
                <span className="form-label">{t('settings.family.taskPhoto')}</span>
                <input
                  type="file"
                  className="form-input"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    try {
                      const dataUrl = await downscaleKidPhoto(file);
                      const stored = await storeKidPhoto(dataUrl);
                      setMemberForm((form) => ({ ...form, kidSavingsImage: stored }));
                    } catch {
                      // The name and amount still save. A photo can be tried again.
                    }
                  }}
                />
              </label>
              {memberForm.kidSavingsImage ? (
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => setMemberForm((form) => ({ ...form, kidSavingsImage: '' }))}
                >
                  {t('settings.family.removePhoto')}
                </button>
              ) : null}
            </div>
          </div>
          <div className="settings-row" style={{ alignItems: 'flex-start' }}>
            <div className="settings-row-label" style={{ paddingTop: 4 }}>{t('settings.family.avatarLabel')}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxWidth: 300 }}>
              {AVATAR_CATEGORIES.flatMap((cat) => cat.emojis).map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 8,
                    border: memberForm.avatar === emoji ? '2px solid var(--accent)' : '1px solid var(--border)',
                    background: memberForm.avatar === emoji ? 'var(--bg-today)' : 'none',
                    fontSize: '1.2rem',
                    cursor: 'pointer',
                    transition: 'all 150ms ease',
                  }}
                  onClick={() => setMemberForm((f) => ({ ...f, avatar: emoji }))}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row" style={{ alignItems: 'flex-start' }}>
            <div className="settings-row-label" style={{ paddingTop: 4 }}>{t('settings.family.colorLabel')}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {MEMBER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`settings-color-circle ${memberForm.color === color ? 'settings-color-circle--selected' : ''}`}
                  style={{ backgroundColor: color }}
                  onClick={() => setMemberForm((f) => ({ ...f, color }))}
                  aria-label={t('settings.family.selectColor', { color })}
                />
              ))}
            </div>
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row-label">{t('settings.family.pinLabel')}</div>
              <div className="settings-row-sublabel">{t('settings.family.pinSublabel')}</div>
            </div>
            {memberForm.pinMode === 'keep' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>{t('settings.family.pinSet')}</span>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => {
                    setMemberPinError(null);
                    setMemberForm((f) => ({ ...f, pinMode: 'edit', pin: '' }));
                  }}
                >
                  {t('settings.family.pinChange')}
                </button>
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => {
                    setMemberPinError(null);
                    setMemberForm((f) => ({ ...f, pinMode: 'clear', pin: '' }));
                  }}
                >
                  {t('settings.family.pinRemove')}
                </button>
              </div>
            ) : (
              <input
                type="password"
                className="settings-input"
                style={{ width: 120 }}
                value={memberForm.pin}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setMemberPinError(null);
                  setMemberForm((f) => ({ ...f, pin: val }));
                }}
                placeholder="****"
                inputMode="numeric"
                maxLength={6}
                aria-label={t('settings.family.pinLabel')}
                aria-invalid={memberPinError ? true : undefined}
                autoComplete="new-password"
              />
            )}
          </div>
          {memberPinError && (
            <p className="kiosk-reveal-error" role="alert" style={{ margin: '0 20px 12px' }}>{memberPinError}</p>
          )}
          {memberForm.role === 'child' && (
            <div className="settings-row" style={{ alignItems: 'flex-start' }}>
              <div>
                <div className="settings-row-label">{t('settings.family.privilegeLabel')}</div>
                <div className="settings-row-sublabel">{t('settings.family.privilegeSublabel')}</div>
              </div>
              <div style={{ minWidth: 240, maxWidth: 360, flex: 1 }}>
                <EntityPicker
                  id="member-privilege-entity"
                  value={memberForm.privilegeEntityId}
                  domains={PRIVILEGE_DOMAINS}
                  emptyLabel={t('common.none')}
                  onChange={(entityId) => setMemberForm((f) => ({ ...f, privilegeEntityId: entityId }))}
                />
              </div>
            </div>
          )}
          <div className="settings-row">
            <div>
              <div className="settings-row-label">{t('settings.family.calendarLabel')}</div>
              <div className="settings-row-sublabel">{t('settings.family.calendarSublabel')}</div>
            </div>
            <select
              className="settings-select"
              value={memberForm.calendar_entity}
              onChange={(e) => setMemberForm((f) => ({ ...f, calendar_entity: e.target.value }))}
            >
              <option value="">{t('common.none')}</option>
              {calendars.map((cal) => (
                <option key={cal.id} value={cal.id}>
                  {cal.name}
                </option>
              ))}
            </select>
          </div>
          <div className="settings-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div>
              <div className="settings-row-label">{t('settings.family.additionalCalendarsLabel')}</div>
              <div className="settings-row-sublabel">
                {t('settings.family.additionalCalendarsSublabel')}
              </div>
            </div>
            {memberForm.additional_calendar_entities.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {memberForm.additional_calendar_entities.map((entityId) => {
                  const cal = calendars.find((c) => c.id === entityId);
                  return (
                    <div
                      key={entityId}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
                    >
                      <span className="settings-row-sublabel">{cal?.name ?? entityId}</span>
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={() =>
                          setMemberForm((f) => ({
                            ...f,
                            additional_calendar_entities: f.additional_calendar_entities.filter(
                              (id) => id !== entityId,
                            ),
                          }))
                        }
                      >
                        {t('common.remove')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            <select
              className="settings-select"
              value=""
              onChange={(e) => {
                const id = e.target.value;
                if (!id) return;
                setMemberForm((f) =>
                  f.additional_calendar_entities.includes(id)
                    ? f
                    : { ...f, additional_calendar_entities: [...f.additional_calendar_entities, id] },
                );
              }}
            >
              <option value="">{t('settings.family.addAnotherCalendar')}</option>
              {calendars
                .filter(
                  (cal) =>
                    cal.id !== memberForm.calendar_entity &&
                    !memberForm.additional_calendar_entities.includes(cal.id),
                )
                .map((cal) => (
                  <option key={cal.id} value={cal.id}>
                    {cal.name}
                  </option>
                ))}
            </select>
          </div>
          <div style={{ padding: '12px 20px 16px', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="settings-btn" onClick={handleCancelMemberForm}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="settings-btn settings-btn--primary"
              onClick={() => { void handleSaveMember(); }}
              disabled={!memberForm.name.trim() || savingMember}
            >
              {memberFormMode === 'edit' ? t('settings.family.saveChanges') : t('settings.family.addMemberBtn')}
            </button>
          </div>
        </div>
      )}
    </>
    );
  };

  // ==== CALENDAR ====
  const renderCalendar = () => (
    <>
      <h2 className="settings-section-title">{t('settings.calendar.title')}</h2>
      <p className="settings-section-desc">{t('settings.calendar.desc')}</p>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.calendar.connectedCalendarsTitle')}</div>
        {calendars.length === 0 ? (
          <div className="settings-row">
            <div className="settings-row-label" style={{ color: 'var(--text-secondary)' }}>
              {t('settings.calendar.noCalendars')}
            </div>
          </div>
        ) : (
          calendars.map((cal, index) => {
            const isHidden = settings.permanentlyHiddenCalendars.includes(cal.id);
            const customColor = settings.calendarColors[cal.id] || '';
            const resolvedColor = resolveCalendarColor(cal.id, index, {
              calendarColors: settings.calendarColors,
              members,
              defaultColor: cal.color,
            });
            const open = colorEditId === cal.id;

            const setColor = (value: string) => {
              onUpdateSettings({
                calendarColors: { ...settings.calendarColors, [cal.id]: value },
              });
            };
            const resetColor = () => {
              const next = { ...settings.calendarColors };
              delete next[cal.id];
              onUpdateSettings({ calendarColors: next });
            };

            return (
              <div key={cal.id} className="settings-calendar-row">
                <div className="settings-row">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    <button
                      type="button"
                      className="settings-calendar-color-swatch"
                      style={{ backgroundColor: resolvedColor }}
                      onClick={() => setColorEditId(open ? null : cal.id)}
                      title={t('settings.calendar.editColor')}
                      aria-label={t('settings.calendar.editColorFor', { name: cal.name })}
                      aria-expanded={open}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="settings-row-label">{cal.name}</div>
                      <div className="settings-row-sublabel">{cal.id}</div>
                    </div>
                  </div>
                  <Toggle
                    checked={!isHidden}
                    onChange={(visible) => {
                      const hidden = settings.permanentlyHiddenCalendars.filter(
                        (id) => id !== cal.id,
                      );
                      if (!visible) hidden.push(cal.id);
                      onUpdateSettings({ permanentlyHiddenCalendars: hidden });
                    }}
                  />
                </div>
                <div className="settings-row">
                  <div>
                    <div className="settings-row-label">{t('settings.calendar.hideFromGuests')}</div>
                    <div className="settings-row-sublabel">{t('settings.calendar.hideFromGuestsHint')}</div>
                  </div>
                  <Toggle
                    checked={(settings.guestHiddenCalendars ?? []).includes(cal.id)}
                    onChange={(hide) => {
                      const next = (settings.guestHiddenCalendars ?? []).filter((id) => id !== cal.id);
                      if (hide) next.push(cal.id);
                      onUpdateSettings({ guestHiddenCalendars: next });
                    }}
                  />
                </div>
                {open && (
                  <div className="settings-color-editor">
                    <div className="settings-color-grid">
                      {CALENDAR_COLOR_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className={`settings-color-circle ${customColor === preset ? 'settings-color-circle--selected' : ''}`}
                          style={{ backgroundColor: preset }}
                          onClick={() => setColor(preset)}
                          aria-label={t('settings.calendar.setColorTo', { name: cal.name, color: preset })}
                        />
                      ))}
                    </div>
                    <div className="settings-color-editor-custom">
                      <label className="settings-color-custom">
                        <input
                          type="color"
                          value={customColor || resolvedColor}
                          onChange={(e) => setColor(e.target.value)}
                          aria-label={t('settings.calendar.chooseCustomColorFor', { name: cal.name })}
                        />
                        <span>{t('common.custom')}</span>
                      </label>
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={resetColor}
                        disabled={!customColor}
                      >
                        {t('settings.calendar.resetToAuto')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.calendar.defaultViewLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.calendar.defaultViewSublabel')}</div>
          </div>
          <Segment
            value={settings.defaultCalendarView}
            options={[
              { value: 'week', label: t('calendar.viewWeek') },
              { value: 'month', label: t('calendar.viewMonth') },
            ]}
            onChange={(v) => onUpdateSettings({ defaultCalendarView: v })}
          />
        </div>
        <div className="settings-row">
          <div className="settings-row-label">{t('settings.calendar.defaultCalendarLabel')}</div>
          <select
            className="settings-select"
            value={settings.defaultCalendar}
            onChange={(e) => onUpdateSettings({ defaultCalendar: e.target.value })}
          >
            <option value="">{t('common.selectEllipsis')}</option>
            {calendars.map((cal) => (
              <option key={cal.id} value={cal.id}>
                {cal.name}
              </option>
            ))}
          </select>
        </div>
        <div className="settings-row">
          <div className="settings-row-label">{t('settings.calendar.defaultEventDurationLabel')}</div>
          <Segment
            value={String(settings.defaultEventDuration)}
            options={[
              { value: '30', label: t('settings.calendar.min30') },
              { value: '60', label: t('settings.calendar.hr1') },
              { value: '120', label: t('settings.calendar.hr2') },
            ]}
            onChange={(v) => onUpdateSettings({ defaultEventDuration: Number(v) as 30 | 60 | 120 })}
          />
        </div>
        <div className="settings-row">
          <div className="settings-row-label">{t('settings.calendar.notificationTimingLabel')}</div>
          <Segment
            value={String(settings.notificationMinutes)}
            options={[
              { value: '5', label: t('settings.calendar.min5') },
              { value: '10', label: t('settings.calendar.min10') },
              { value: '15', label: t('settings.calendar.min15') },
              { value: '30', label: t('settings.calendar.min30') },
            ]}
            onChange={(v) => onUpdateSettings({ notificationMinutes: Number(v) as 5 | 10 | 15 | 30 })}
          />
        </div>
      </div>
    </>
  );

  // ==== INTEGRATIONS ====
  const renderIntegrations = () => (
    <>
      <h2 className="settings-section-title">{t('settings.integrations.title')}</h2>
      <p className="settings-section-desc">{t('settings.integrations.desc')}</p>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.integrations.homeAssistantTitle')}</div>
        <div className="settings-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              className={`settings-status-dot ${haStatusConnected ? 'settings-status-dot--connected' : 'settings-status-dot--disconnected'}`}
            />
            <div>
              <div className="settings-row-label">{t('settings.integrations.connectionStatusLabel')}</div>
              <div className="settings-row-sublabel settings-status-lines">
                <span>{t(haStatusLabel())}</span>
                {haUrl ? <span>{haUrl}</span> : null}
              </div>
            </div>
          </div>
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.integrations.weatherEntityLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.integrations.weatherEntitySublabel')}</div>
          </div>
          <input
            type="text"
            className="settings-input"
            value={settings.weatherEntity}
            onChange={(e) => onUpdateSettings({ weatherEntity: e.target.value })}
          placeholder="weather.home"
        />
        </div>
      </div>

      <HomeSensorsSettings
        enabled={settings.homeSensorsEnabled}
        sensors={settings.homeSensors}
        onChange={onUpdateSettings}
      />

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.integrations.grocyTitle')}</div>
        <div className="settings-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              className={`settings-status-dot ${settings.grocyEnabled ? 'settings-status-dot--connected' : 'settings-status-dot--disconnected'}`}
            />
            <div>
              <div className="settings-row-label">{t('settings.integrations.grocyLabel')}</div>
              <div className="settings-row-sublabel">{t('settings.integrations.grocySublabel')}</div>
            </div>
          </div>
          <Toggle
            checked={settings.grocyEnabled}
            onChange={(v) => onUpdateSettings({ grocyEnabled: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.integrations.grocyExpiringLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.integrations.grocyExpiringSublabel')}</div>
          </div>
          <Toggle
            checked={settings.grocyExpiringEnabled}
            onChange={(v) => onUpdateSettings({ grocyExpiringEnabled: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.integrations.grocyMissingLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.integrations.grocyMissingSublabel')}</div>
          </div>
          <Toggle
            checked={settings.grocyMissingEnabled}
            onChange={(v) => onUpdateSettings({ grocyMissingEnabled: v })}
          />
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.integrations.anylistTitle')}</div>
        <div className="settings-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              className={`settings-status-dot ${settings.anylistEnabled ? 'settings-status-dot--connected' : 'settings-status-dot--disconnected'}`}
            />
            <div>
              <div className="settings-row-label">{t('settings.integrations.anylistLabel')}</div>
              <div className="settings-row-sublabel">{t('settings.integrations.anylistSublabel')}</div>
            </div>
          </div>
          <Toggle
            checked={settings.anylistEnabled}
            onChange={(v) => onUpdateSettings({ anylistEnabled: v })}
          />
        </div>
      </div>

      <MealieIntegrationStatus
        skipDuplicates={settings.mealieSkipDuplicates === true}
        onSkipDuplicatesChange={(value) => onUpdateSettings({ mealieSkipDuplicates: value })}
      />

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.integrations.groceryTitle')}</div>
        <div className="settings-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
          <div>
            <div className="settings-row-label">{t('settings.integrations.groceryListsLabel')}</div>
            <div className="settings-row-sublabel">
              {t('settings.integrations.groceryListsSublabel')}
            </div>
          </div>
          {todoLists.length === 0 ? (
            <div className="settings-row-sublabel">
              {t('settings.integrations.noTodoListsFound')}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {todoLists.map(list => {
                const isChecked = settings.groceryListIds.includes(list.id);
                return (
                  <label
                    key={list.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border)',
                      background: isChecked ? 'var(--bg-today)' : 'var(--bg-surface)',
                      cursor: 'pointer',
                      transition: 'all 150ms ease',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => {
                        const newIds = e.target.checked
                          ? [...settings.groceryListIds, list.id]
                          : settings.groceryListIds.filter(id => id !== list.id);
                        onUpdateSettings({ groceryListIds: newIds });
                      }}
                      style={{ width: 16, height: 16 }}
                    />
                    <span style={{ flex: 1, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                      {list.name}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.integrations.defaultGroceryListLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.integrations.defaultGroceryListSublabel')}</div>
          </div>
          <select
            className="settings-input"
            value={settings.defaultGroceryList}
            onChange={(e) => onUpdateSettings({ defaultGroceryList: e.target.value })}
          >
            <option value="">{t('settings.integrations.autoFirstAvailable')}</option>
            {todoLists.map(list => (
              <option key={list.id} value={list.id}>{list.name}</option>
            ))}
          </select>
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.integrations.shoppingEntityLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.integrations.shoppingEntitySublabel')}</div>
          </div>
          <select
            className="settings-input"
            value={settings.shoppingEntity}
            onChange={(e) => onUpdateSettings({ shoppingEntity: e.target.value })}
          >
            <option value="">{t('common.none')}</option>
            {todoLists.map(list => (
              <option key={list.id} value={list.id}>{list.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.integrations.musicAssistantTitle')}</div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.integrations.defaultPlayerLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.integrations.defaultPlayerSublabel')}</div>
          </div>
          <input
            type="text"
            className="settings-input"
            value={settings.musicDefaultPlayer}
            onChange={(e) => onUpdateSettings({ musicDefaultPlayer: e.target.value })}
            placeholder="media_player.living_room"
          />
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.integrations.photosTitle')}</div>
        <PhotoSourceSettings
          photoDirectory={settings.photoDirectory}
          onPhotoDirectory={(photoDirectory) => onUpdateSettings({ photoDirectory })}
        />
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.integrations.slideshowIntervalLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.integrations.slideshowIntervalSublabel')}</div>
          </div>
          <Slider
            value={settings.photoInterval}
            min={10}
            max={120}
            step={5}
            unit="s"
            onChange={(v) => onUpdateSettings({ photoInterval: v })}
          />
        </div>
        <div className="settings-row">
          <div className="settings-row-label">{t('settings.integrations.transitionStyleLabel')}</div>
          <Segment
            value={settings.photoTransition}
            options={[
              { value: 'fade', label: t('settings.integrations.fade') },
              { value: 'slide', label: t('settings.integrations.slide') },
            ]}
            onChange={(v) => onUpdateSettings({ photoTransition: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.integrations.photoWeatherLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.integrations.photoWeatherSublabel')}</div>
          </div>
          <Toggle
            ariaLabel={t('settings.integrations.photoWeatherLabel')}
            checked={settings.showWeatherOnPhotos}
            onChange={(v) => onUpdateSettings({ showWeatherOnPhotos: v })}
          />
        </div>
      </div>
    </>
  );

  // ==== DISPLAY ====
  const renderDisplay = () => (
    <>
      <h2 className="settings-section-title">{t('settings.display.title')}</h2>
      <p className="settings-section-desc">{t('settings.display.desc')}</p>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">
              {t(holdToTalkAvailable() ? 'settings.display.voiceButtonLabel' : 'settings.display.assistButtonLabel')}
            </div>
            <div className="settings-row-sublabel">
              {t(holdToTalkAvailable() ? 'settings.display.voiceButtonSublabel' : 'settings.display.assistButtonSublabel')}
            </div>
          </div>
          <Toggle
            checked={settings.voiceButton}
            onChange={(v) => onUpdateSettings({ voiceButton: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.magicImportLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.magicImportSublabel')}</div>
          </div>
          <Toggle
            checked={settings.magicImport}
            onChange={(v) => onUpdateSettings({ magicImport: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.magicImportHaAgentLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.magicImportHaAgentSublabel')}</div>
          </div>
          <Toggle
            checked={settings.magicImportUseHaAgent}
            onChange={(v) => onUpdateSettings({ magicImportUseHaAgent: v })}
          />
        </div>
        <div className="settings-row" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="settings-row-label">{t('settings.display.magicImportAiTaskLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.magicImportAiTaskSublabel')}</div>
          </div>
          <div style={{ minWidth: 240, maxWidth: 360, flex: 1 }}>
            <EntityPicker
              id="magic-import-ai-task"
              value={settings.magicImportAiTaskEntity}
              domains={['ai_task']}
              emptyLabel={t('common.none')}
              onChange={(entityId) => onUpdateSettings({ magicImportAiTaskEntity: entityId })}
            />
          </div>
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.screenSaverLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.screenSaverSublabel')}</div>
          </div>
          <Toggle
            checked={settings.screenSaverEnabled}
            onChange={(v) => onUpdateSettings({ screenSaverEnabled: v })}
          />
        </div>
        {settings.screenSaverEnabled && (
          <>
            <div className="settings-row">
              <div>
                <label className="settings-row-label" htmlFor="screen-saver-mode">{t('settings.display.screenSaverModeLabel')}</label>
                <div className="settings-row-sublabel">{t('settings.display.screenSaverModeSublabel')}</div>
              </div>
              <select
                id="screen-saver-mode"
                className="settings-select"
                value={displayedScreenSaverMode}
                onChange={(e) => onUpdateSettings({ screenSaverMode: normalizeScreenSaverMode(e.target.value) })}
              >
                <option value="clock">{t('settings.display.screenSaverModeClock')}</option>
                <option value="photos">{t('settings.display.screenSaverModePhotos')}</option>
                <option value="photos_clock">{t('settings.display.screenSaverModePhotosClock')}</option>
                {cameraOffered && (
                  <>
                    <option value="camera">{t('settings.display.screenSaverModeCamera')}</option>
                    <option value="camera_clock">{t('settings.display.screenSaverModeCameraClock')}</option>
                  </>
                )}
              </select>
            </div>
            {(screenSaverModeShowsPhotos(screenSaverMode)
              || (cameraOffered && screenSaverModeShowsCamera(screenSaverMode))) && (
              <div className="settings-row">
                <div>
                  <label className="settings-row-label" htmlFor="screen-saver-photo-fit">{t('settings.display.screenSaverPhotoFitLabel')}</label>
                  <div className="settings-row-sublabel">{t('settings.display.screenSaverPhotoFitSublabel')}</div>
                </div>
                <select
                  id="screen-saver-photo-fit"
                  className="settings-select"
                  value={settings.screenSaverPhotoFit === 'contain' ? 'contain' : 'cover'}
                  onChange={(e) => onUpdateSettings({
                    screenSaverPhotoFit: e.target.value === 'contain' ? 'contain' : 'cover',
                  })}
                >
                  <option value="cover">{t('settings.display.screenSaverPhotoFitCover')}</option>
                  <option value="contain">{t('settings.display.screenSaverPhotoFitContain')}</option>
                </select>
              </div>
            )}
            {cameraOffered && screenSaverModeShowsCamera(screenSaverMode) && (
              <div className="settings-row">
                <div>
                  <label className="settings-row-label" htmlFor="screen-saver-camera">{t('settings.display.screenSaverCameraEntityLabel')}</label>
                  <div className="settings-row-sublabel">{t('settings.display.screenSaverCameraEntitySublabel')}</div>
                </div>
                <div style={{ minWidth: 240, maxWidth: 360, flex: 1 }}>
                  <EntityPicker
                    id="screen-saver-camera"
                    value={settings.screenSaverCameraEntity || ''}
                    domains={['camera']}
                    emptyLabel={t('common.none')}
                    onChange={(entityId) => onUpdateSettings({ screenSaverCameraEntity: entityId })}
                  />
                </div>
              </div>
            )}
            {tilesOffered && (
              <div className="settings-row">
                <div>
                  <div className="settings-row-label">{t('settings.display.screenSaverTilesLabel')}</div>
                  <div className="settings-row-sublabel">{t('settings.display.screenSaverTilesSublabel')}</div>
                </div>
                <div style={{ minWidth: 240, maxWidth: 360, flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {Array.from({ length: SCREEN_SAVER_TILE_CAP }, (_, index) => {
                    const tiles = normalizeScreenSaverTiles(settings.screenSaverTiles);
                    return (
                      <EntityPicker
                        key={`screen-saver-tile-${index}`}
                        id={`screen-saver-tile-${index}`}
                        value={tiles[index] || ''}
                        emptyLabel={t('common.none')}
                        onChange={(entityId) => {
                          const next = [...tiles];
                          if (!entityId) next.splice(index, 1);
                          else next[index] = entityId;
                          onUpdateSettings({ screenSaverTiles: normalizeScreenSaverTiles(next) });
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            )}
            <div className="settings-row">
              <div>
                <div className="settings-row-label">{t('settings.display.dimAfterLabel')}</div>
                <div className="settings-row-sublabel">{t('settings.display.dimAfterSublabel')}</div>
              </div>
              <Slider
                value={settings.dimTimeout}
                min={1}
                max={30}
                unit=" min"
                onChange={(v) => onUpdateSettings({ dimTimeout: v })}
              />
            </div>
            <div className="settings-row">
              <div>
                <div className="settings-row-label">{t('settings.display.screenSaverAfterLabel')}</div>
                <div className="settings-row-sublabel">{t('settings.display.screenSaverAfterSublabel')}</div>
              </div>
              <Slider
                value={settings.screenSaverTimeout}
                min={5}
                max={60}
                step={5}
                unit=" min"
                onChange={(v) => onUpdateSettings({ screenSaverTimeout: v })}
              />
            </div>
          </>
        )}
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.alwaysOnLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.alwaysOnSublabel')}</div>
          </div>
          <Toggle
            checked={settings.alwaysOnDisplay}
            onChange={(v) => onUpdateSettings({ alwaysOnDisplay: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.showSecondsLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.showSecondsSublabel')}</div>
          </div>
          <Toggle
            checked={settings.showSeconds}
            onChange={(v) => onUpdateSettings({ showSeconds: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.kioskModeLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.kioskModeSublabel')}</div>
          </div>
          <Toggle
            checked={settings.kioskMode}
            onChange={(v) => onUpdateSettings({ kioskMode: v })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.kioskRevealLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.kioskRevealSublabel')}</div>
          </div>
          <Toggle
            checked={settings.kioskRevealGesture}
            onChange={(v) => onUpdateSettings({ kioskRevealGesture: v })}
          />
        </div>
      </div>

      <h2 className="settings-section-title" style={{ marginTop: 32 }}>{t('settings.display.guestModeTitle')}</h2>
      <p className="settings-section-desc">{t('settings.display.guestModeDesc')}</p>
      <div className="settings-group">
        <div className="settings-row" style={{ alignItems: 'flex-start' }}>
          <div>
            <label className="settings-row-label" htmlFor="guest-pin">{t('settings.display.guestPinLabel')}</label>
            <div className="settings-row-sublabel">{t('settings.display.guestPinSublabel')}</div>
          </div>
          <input
            id="guest-pin"
            type="password"
            className="settings-input"
            style={{ width: 120 }}
            value={guestPinDraft}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, '').slice(0, 6);
              setGuestPinDraft(next);
              const request = guestPinRequest.current + 1;
              guestPinRequest.current = request;
              if (guestPinProblem(next) === 'length') {
                setGuestPinError(t('settings.display.guestPinLength'));
                return;
              }
              if (normalizePin(next).length === 0) {
                setGuestPinError(null);
                if (onDeviceMode) {
                  void clearOnDeviceGuestPin().then(() => onUpdateSettings({ guestPin: '' }));
                } else {
                  onUpdateSettings({ guestPin: '' });
                }
                return;
              }
              void verifyFamilyPin(next).then(async (result) => {
                if (guestPinRequest.current !== request) return;
                if (result.status === 'accepted') {
                  setGuestPinError(t('settings.display.guestPinMatchesMember'));
                  return;
                }
                if (result.status === 'locked') {
                  setGuestPinError(t('gesture.pinLocked'));
                  return;
                }
                if (result.status !== 'rejected') {
                  setGuestPinError(t('gesture.pinUnreachable'));
                  return;
                }
                setGuestPinError(null);
                if (onDeviceMode) {
                  try {
                    await setOnDeviceGuestPin(next);
                    // Digits live only in the salted vault — not in settings.
                    onUpdateSettings({ guestPin: '' });
                    setGuestPinDraft('');
                  } catch {
                    setGuestPinError(t('settings.display.guestPinLength'));
                  }
                  return;
                }
                onUpdateSettings({ guestPin: next });
              });
            }}
            placeholder="****"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            aria-invalid={guestPinError ? true : undefined}
          />
        </div>
        {guestPinError && (
          <p className="kiosk-reveal-error" role="alert" style={{ margin: '0 20px 12px' }}>{guestPinError}</p>
        )}
        <div className="settings-row">
          <div>
            <label className="settings-row-label" htmlFor="guest-timeout">{t('settings.display.guestTimeoutLabel')}</label>
            <div className="settings-row-sublabel">{t('settings.display.guestTimeoutSublabel')}</div>
          </div>
          <select
            id="guest-timeout"
            className="settings-select"
            value={settings.guestTimeoutHours == null ? 'none' : String(settings.guestTimeoutHours)}
            onChange={(e) => {
              const value = e.target.value;
              onUpdateSettings({
                guestTimeoutHours: value === 'none' ? null : Number(value),
              });
            }}
          >
            {[1, 2, 4, 8, 12, 24].map((hours) => (
              <option key={hours} value={String(hours)}>
                {hours === 1
                  ? t('settings.display.guestTimeoutHour')
                  : t('settings.display.guestTimeoutHours', { count: hours })}
              </option>
            ))}
            <option value="none">{t('settings.display.guestTimeoutNone')}</option>
          </select>
        </div>
      </div>

      <h2 className="settings-section-title" style={{ marginTop: 32 }}>{t('settings.display.nightModeTitle')}</h2>
      <p className="settings-section-desc">{t('settings.display.nightModeDesc')}</p>
      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.nightModeEnabledLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.nightModeEnabledSublabel')}</div>
          </div>
          <Toggle
            checked={settings.nightModeEnabled}
            onChange={(v) => onUpdateSettings({ nightModeEnabled: v })}
          />
        </div>
        {settings.nightModeEnabled && (
          <>
            <div className="settings-row">
              <div className="settings-row-label">{t('settings.display.nightModeStartLabel')}</div>
              <input
                type="time"
                className="settings-time-input"
                value={settings.nightModeStart}
                onChange={(e) => onUpdateSettings({ nightModeStart: e.target.value })}
              />
            </div>
            <div className="settings-row">
              <div className="settings-row-label">{t('settings.display.nightModeEndLabel')}</div>
              <input
                type="time"
                className="settings-time-input"
                value={settings.nightModeEnd}
                onChange={(e) => onUpdateSettings({ nightModeEnd: e.target.value })}
              />
            </div>
            <div className="settings-row">
              <div>
                <div className="settings-row-label">{t('settings.display.nightModeOverrideLabel')}</div>
                <div className="settings-row-sublabel">{t('settings.display.nightModeOverrideSublabel')}</div>
              </div>
              <Segment
                value={settings.nightModeOverride}
                options={[
                  { value: 'schedule', label: t('settings.display.nightModeOverrideSchedule') },
                  { value: 'on', label: t('settings.display.nightModeOverrideOn') },
                  { value: 'off', label: t('settings.display.nightModeOverrideOff') },
                ]}
                onChange={(v) => onUpdateSettings({ nightModeOverride: v })}
              />
            </div>
            <div className="settings-row">
              <div>
                <div className="settings-row-label">{t('settings.display.nightModeBrightnessLabel')}</div>
                <div className="settings-row-sublabel">{t('settings.display.nightModeBrightnessSublabel')}</div>
              </div>
              <Slider
                value={settings.nightModeBrightness}
                min={5}
                max={100}
                step={5}
                unit="%"
                onChange={(v) => onUpdateSettings({ nightModeBrightness: v })}
              />
            </div>
            <div className="settings-row">
              <div>
                <div className="settings-row-label">{t('settings.display.nightModeClockOnlyLabel')}</div>
                <div className="settings-row-sublabel">{t('settings.display.nightModeClockOnlySublabel')}</div>
              </div>
              <Toggle
                checked={settings.nightModeClockOnly}
                onChange={(v) => onUpdateSettings({ nightModeClockOnly: v })}
              />
            </div>
          </>
        )}
      </div>

      <h2 className="settings-section-title" style={{ marginTop: 32 }}>{t('settings.display.personalFocusTitle')}</h2>
      <p className="settings-section-desc">
        {t('settings.display.personalFocusDesc')}
      </p>
      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.personalFocusEnabledLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.personalFocusEnabledSublabel')}</div>
          </div>
          <Toggle
            checked={settings.personalFocusEnabled !== false}
            onChange={(value) => onUpdateSettings({ personalFocusEnabled: value })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.personalFocusIdleLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.personalFocusIdleSublabel')}</div>
          </div>
          <Slider
            value={settings.personalFocusIdleMinutes}
            min={0}
            max={30}
            step={1}
            unit=" min"
            onChange={(value) => onUpdateSettings({ personalFocusIdleMinutes: value })}
          />
        </div>
      </div>

      <h2 className="settings-section-title" style={{ marginTop: 32 }}>{t('settings.display.kidDisplayTitle')}</h2>
      <p className="settings-section-desc">
        {t('settings.display.kidDisplayDesc')}
      </p>
      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.kidSounds')}</div>
            <div className="settings-row-sublabel">{t('settings.display.kidSoundsSublabel')}</div>
          </div>
          <Toggle checked={settings.kidSounds !== false} onChange={(value) => onUpdateSettings({ kidSounds: value })} />
        </div>
        <div className="settings-row">
          <div className="settings-row-label">{t('settings.display.kidCelebration')}</div>
          <Segment
            value={settings.kidCelebration === 'calm' || settings.kidCelebration === 'party' ? settings.kidCelebration : 'normal'}
            options={[
              { value: 'calm', label: t('settings.display.kidCelebrationCalm') },
              { value: 'normal', label: t('settings.display.kidCelebrationNormal') },
              { value: 'party', label: t('settings.display.kidCelebrationParty') },
            ]}
            onChange={(value) => onUpdateSettings({ kidCelebration: value })}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.display.familyMemberLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.display.familyMemberSublabel')}</div>
          </div>
          <select
            className="settings-select"
            value={kidDisplayMemberId}
            onChange={(e) => {
              setKidDisplayMemberId(e.target.value);
              setCopiedFocusUrl(false);
            }}
          >
            <option value="">{t('settings.display.chooseAMember')}</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.avatar} {m.name}
              </option>
            ))}
          </select>
        </div>
        {kidDisplayMemberId && (
          <>
            <div className="settings-row">
              <div>
                <div className="settings-row-label">{t('settings.display.useOnDeviceLabel')}</div>
                <div className="settings-row-sublabel">
                  {t('settings.display.useOnDeviceSublabel')}
                </div>
              </div>
              <button
                type="button"
                className="settings-btn settings-btn--primary"
                onClick={() => onEnterFocusMode(kidDisplayMemberId)}
              >
                {t('common.start')}
              </button>
            </div>
            <div className="settings-row">
              <div>
                <div className="settings-row-label">{t('settings.display.displayUrlLabel')}</div>
                <div className="settings-row-sublabel">
                  {t('settings.display.displayUrlSublabel')}
                </div>
              </div>
              <button
                type="button"
                className="settings-btn"
                onClick={() => {
                  const url = buildFocusUrl(kidDisplayMemberId);
                  if (!navigator.clipboard) {
                    window.prompt(t('settings.display.copyUrlPrompt'), url);
                    return;
                  }
                  navigator.clipboard
                    .writeText(url)
                    .then(() => setCopiedFocusUrl(true))
                    .catch(() => {
                      window.prompt(t('settings.display.copyUrlPrompt'), url);
                    });
                }}
              >
                {copiedFocusUrl ? t('settings.display.copied') : t('settings.display.copyUrl')}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );

  // ==== MEALS ====
  const renderMeals = () => {
    const defaultLabel = (mealType: MealType) => t(`meals.${mealType.toLowerCase()}` as 'meals.breakfast');
    const toggleHidden = (
      key: 'hiddenMenuMealTypes' | 'hiddenMealsPageMealTypes',
      mealType: MealType,
      show: boolean,
    ) => {
      const current = settings[key];
      const next = show
        ? current.filter((entry) => entry !== mealType)
        : current.includes(mealType)
          ? current
          : [...current, mealType];
      onUpdateSettings({ [key]: next });
    };

    return (
      <>
        <h2 className="settings-section-title">{t('settings.meals.title')}</h2>
        <p className="settings-section-desc">{t('settings.meals.desc')}</p>
        <div className="settings-group">
          {MEAL_TYPES.map((mealType) => {
            const custom = settings.mealTypeLabels[mealType] ?? '';
            return (
              <div key={mealType} className="settings-row" style={{ alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="settings-row-label">{defaultLabel(mealType)}</div>
                  <div className="settings-row-sublabel">{t('settings.meals.slotIdHint', { id: mealType })}</div>
                  <label className="settings-row-sublabel" htmlFor={`meal-label-${mealType}`}>
                    {t('settings.meals.customName')}
                  </label>
                  <input
                    id={`meal-label-${mealType}`}
                    type="text"
                    className="settings-input settings-input--wide"
                    value={custom}
                    placeholder={defaultLabel(mealType)}
                    maxLength={40}
                    onChange={(event) => {
                      const value = event.target.value;
                      const next = { ...settings.mealTypeLabels };
                      if (value.trim()) next[mealType] = value;
                      else delete next[mealType];
                      onUpdateSettings({ mealTypeLabels: next });
                    }}
                  />
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="settings-row-sublabel">{t('settings.meals.showOnMenu')}</span>
                    <Toggle
                      checked={!settings.hiddenMenuMealTypes.includes(mealType)}
                      onChange={(show) => toggleHidden('hiddenMenuMealTypes', mealType, show)}
                      ariaLabel={`${t('settings.meals.showOnMenu')} ${defaultLabel(mealType)}`}
                    />
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="settings-row-sublabel">{t('settings.meals.showOnPage')}</span>
                    <Toggle
                      checked={!settings.hiddenMealsPageMealTypes.includes(mealType)}
                      onChange={(show) => toggleHidden('hiddenMealsPageMealTypes', mealType, show)}
                      ariaLabel={`${t('settings.meals.showOnPage')} ${defaultLabel(mealType)}`}
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </>
    );
  };

  // ==== CHORES ====
  const renderChores = () => (
    <>
      <h2 className="settings-section-title">{t('settings.chores.title')}</h2>
      <p className="settings-section-desc">{t('settings.chores.desc')}</p>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.chores.enableLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.chores.enableSublabel')}</div>
          </div>
          <Toggle
            checked={settings.choresEnabled}
            onChange={(v) => onUpdateSettings({ choresEnabled: v })}
          />
        </div>
      </div>

      {settings.choresEnabled && (
        <>
          <div className="settings-group">
            <div className="settings-row">
              <div>
                <label htmlFor="chores-reset-time" className="settings-row-label">
                  {t('settings.chores.dailyResetTimeLabel')}
                </label>
                <div className="settings-row-sublabel">{t('settings.chores.dailyResetTimeSublabel')}</div>
              </div>
              <DailyResetTimeField
                id="chores-reset-time"
                value={settings.choresResetTime}
                onChange={(choresResetTime) => onUpdateSettings({ choresResetTime })}
              />
            </div>
            <div className="settings-row">
              <div>
                <div className="settings-row-label">{t('settings.chores.streakDurationLabel')}</div>
                <div className="settings-row-sublabel">{t('settings.chores.streakDurationSublabel')}</div>
              </div>
              <Slider
                value={settings.streakDays}
                min={3}
                max={30}
                unit=" days"
                onChange={(v) => onUpdateSettings({ streakDays: v })}
              />
            </div>
          </div>

          <div className="settings-group">
            <div className="settings-group-title">{t('settings.chores.rewardsTitle')}</div>
            <div className="settings-row">
              <div className="settings-row-label">{t('settings.chores.currencySymbolLabel')}</div>
              <Segment
                value={settings.currencySymbol}
                options={[
                  { value: '$', label: '$' },
                  { value: '\u20ac', label: '\u20ac' },
                  { value: '\u00a3', label: '\u00a3' },
                  { value: '\u2b50', label: '\u2b50' },
                ]}
                onChange={(v) => onUpdateSettings({ currencySymbol: v })}
              />
            </div>
            <div className="settings-row">
              <div className="settings-row-label">{t('settings.chores.payoutScheduleLabel')}</div>
              <Segment
                value={settings.payoutSchedule}
                options={[
                  { value: 'weekly', label: t('settings.chores.weekly') },
                  { value: 'monthly', label: t('settings.chores.monthly') },
                ]}
                onChange={(v) => onUpdateSettings({ payoutSchedule: v })}
              />
            </div>
          </div>
        </>
      )}
    </>
  );

  // ==== ABOUT ====
  const renderAbout = () => (
    <>
      <h2 className="settings-section-title">{t('settings.about.title')}</h2>
      <p className="settings-section-desc">{t('settings.about.desc')}</p>

      <div className="settings-group">
        <div className="settings-about-row">
          <span className="settings-about-label">{t('settings.about.version')}</span>
          <span className="settings-about-value">{__APP_VERSION__}</span>
        </div>
        <div className="settings-about-row">
          <span className="settings-about-label">{t('settings.about.homeAssistant')}</span>
          <span className="settings-about-value">
            <span
              className={`settings-status-dot ${haStatusConnected ? 'settings-status-dot--connected' : 'settings-status-dot--disconnected'}`}
              style={{ display: 'inline-block', marginRight: 6, verticalAlign: 'middle' }}
            />
            {t(haStatusLabel())}
          </span>
        </div>
        <div className="settings-about-row">
          <span className="settings-about-label">{t('settings.about.haUrl')}</span>
          <span className="settings-about-value">{haUrl}</span>
        </div>
        {addonUrl && (
          <div className="settings-about-row">
            <span className="settings-about-label">{t('settings.about.addonUrl')}</span>
            <span className="settings-about-value">{addonUrl}</span>
          </div>
        )}
        {remoteUi && (
          <div className="settings-row">
            <div>
              <div className="settings-row-label">{t('settings.about.remoteUiLabel')}</div>
              {remoteUi.paused ? (
                <div className="settings-row-sublabel">{t('settings.about.remoteUiPausedNote')}</div>
              ) : (
                <div className="settings-row-sublabel">{t('settings.about.remoteUiSublabel')}</div>
              )}
              {!remoteUi.paused && remoteUi.insecurePairing && (
                <div className="settings-row-sublabel">{t('settings.about.remoteUiHttpNote')}</div>
              )}
              {!remoteUi.paused && remoteUi.enabled && remoteUi.usingBundledThisLaunch && (
                <div className="settings-row-sublabel">{t('settings.about.remoteUiBundledNote')}</div>
              )}
            </div>
            <Toggle
              checked={remoteUi.paused ? false : remoteUi.enabled}
              disabled={remoteUi.paused}
              ariaLabel={t('settings.about.remoteUiLabel')}
              onChange={remoteUi.onChange}
            />
          </div>
        )}
        {((addonUrl && onDisconnectAddon) || (demoMode && onDisconnectAddon) || (onDeviceMode && onDisconnectAddon)) && (
          <div style={{ padding: '4px 20px 16px' }}>
            <button
              type="button"
              className="settings-btn settings-btn--danger"
              onClick={() => {
                const confirmKey = demoMode
                  ? 'settings.about.exitDemoConfirm'
                  : onDeviceMode
                    ? 'settings.onDevice.connectConfirm'
                    : 'settings.about.disconnectConfirm';
                if (window.confirm(t(confirmKey))) onDisconnectAddon();
              }}
            >
              {t(demoMode
                ? 'settings.about.exitDemo'
                : onDeviceMode
                  ? 'settings.onDevice.connectButton'
                  : 'settings.about.disconnect')}
            </button>
          </div>
        )}
        <div className="settings-about-row">
          <span className="settings-about-label">{t('settings.about.sourceCode')}</span>
          <span className="settings-about-value">
            <a href="https://github.com/asachs01/beacon" target="_blank" rel="noopener noreferrer">
              {t('settings.about.github')}
            </a>
          </span>
        </div>
        <div className="settings-about-row">
          <span className="settings-about-value">
            <a href={ABOUT_LEGAL_LINKS.privacyPolicy} target="_blank" rel="noopener noreferrer">
              {t('settings.about.privacyPolicy')}
            </a>
          </span>
        </div>
        <div className="settings-about-row">
          <span className="settings-about-value">
            <a href={ABOUT_LEGAL_LINKS.termsOfUse} target="_blank" rel="noopener noreferrer">
              {t('settings.about.termsOfUse')}
            </a>
          </span>
        </div>
        <div className="settings-about-row">
          <span className="settings-about-label">{t('settings.about.license')}</span>
          <span className="settings-about-value">MIT</span>
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.about.debugTitle')}</div>
        <div style={{ padding: '12px 20px 16px' }}>
          <div className="settings-btn-group">
            <button type="button" className="settings-btn" onClick={handleExport}>
              {t('settings.about.exportSettings')}
            </button>
            <button type="button" className="settings-btn" onClick={handleImport}>
              {t('settings.about.importSettings')}
            </button>
            <button
              type="button"
              className="settings-btn settings-btn--danger"
              onClick={onClearLocalStorage}
            >
              {t('settings.about.clearLocalStorage')}
            </button>
            <button
              type="button"
              className="settings-btn settings-btn--danger"
              onClick={onResetSettings}
            >
              {t('settings.about.resetToDefaults')}
            </button>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="settings-view">
      <nav className="settings-nav">
        <div className="settings-nav-header">{t('settings.title')}</div>
        {visibleNavItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`settings-nav-item ${activeSection === item.id ? 'settings-nav-item--active' : ''}`}
            onClick={() => setActiveSection(item.id)}
          >
            {item.icon}
            {t(item.labelKey)}
          </button>
        ))}
      </nav>
      <div className="settings-content">{renderSection()}</div>
    </div>
  );
}
