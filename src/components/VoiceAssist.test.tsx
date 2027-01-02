import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from '../fonts/selection';
import type { BeaconSettings } from '../hooks/useSettings';
import { ANDROID_SHELL_UA_TOKEN } from '../native/android-shell';
import { holdToTalkAvailable, voiceAssistVisible } from '../voice/assist';
import { SettingsView } from './SettingsView';
import { VoiceAssist } from './VoiceAssist';

type PlatformName = 'web' | 'android' | 'ios';

function setPlatform(name: PlatformName) {
  const host = globalThis as typeof globalThis & {
    androidBridge?: object;
    webkit?: { messageHandlers?: { bridge?: object } };
  };
  delete host.androidBridge;
  if (host.webkit?.messageHandlers) delete host.webkit.messageHandlers.bridge;
  if (name === 'android') host.androidBridge = {};
  if (name === 'ios') host.webkit = { messageHandlers: { bridge: {} } };
}

class FakeRecognition {
  static constructed = 0;
  lang = '';
  interimResults = false;
  continuous = false;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;

  constructor() {
    FakeRecognition.constructed += 1;
  }
}

function installSpeechRecognition() {
  FakeRecognition.constructed = 0;
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.defineProperty(window, 'SpeechRecognition', {
    value: FakeRecognition,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, 'webkitSpeechRecognition', {
    value: undefined,
    configurable: true,
    writable: true,
  });
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => {};
  }
}

function renderAssist(voiceButton = true) {
  if (!voiceAssistVisible(voiceButton)) {
    return render(<div data-testid="assist-host" />);
  }
  return render(
    <div data-testid="assist-host">
      <VoiceAssist
        placement="kiosk"
        getClient={() => null}
        onNavigate={() => {}}
        onRefreshChores={() => {}}
      />
    </div>,
  );
}

const displaySettings = {
  familyName: 'Rivera',
  saveConfigInBrowser: true,
  defaultView: 'dashboard',
  timeFormat: '12h',
  weekStartsOn: 0,
  locale: 'en-US',
  themeId: 'skylight',
  autoDarkMode: false,
  darkModeStart: '19:00',
  darkModeEnd: '06:00',
  fontScale: 'normal',
  headingFont: DEFAULT_HEADING_FONT,
  bodyFont: DEFAULT_BODY_FONT,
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
  weatherEntity: 'weather.home',
  grocyEnabled: false,
  grocyExpiringEnabled: false,
  grocyMissingEnabled: false,
  anylistEnabled: false,
  defaultGroceryList: '',
  groceryListIds: [],
  shoppingEntity: '',
  musicDefaultPlayer: '',
  photoDirectory: '/media/beacon/photos',
  photoInterval: 30,
  photoTransition: 'fade',
  homeSensorsEnabled: false,
  homeSensors: [],
  dashboardLayout: 'default',
  advancedDashboard: false,
  screenSaverEnabled: false,
  screenSaverMode: 'clock',
  screenSaverPhotoFit: 'cover',
  dimTimeout: 5,
  screenSaverTimeout: 5,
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
  choresEnabled: true,
  choresResetTime: '00:00',
  streakDays: 7,
  currencySymbol: '$',
  payoutSchedule: 'weekly',
  nightModeEnabled: false,
  nightModeStart: '21:00',
  nightModeEnd: '06:30',
  nightModeOverride: 'schedule',
  nightModeBrightness: 30,
  nightModeClockOnly: false,
  kidSounds: true,
  kidCelebration: 'normal',
} as BeaconSettings;

function renderDisplaySettings() {
  render(
    <SettingsView
      settings={displaySettings}
      onUpdateSettings={() => {}}
      onResetSettings={() => {}}
      onExportSettings={() => ''}
      onImportSettings={() => {}}
      onClearLocalStorage={() => {}}
      fontStatus={{ headingFellBack: false, bodyFellBack: false }}
      members={[]}
      onAddMember={() => {}}
      onUpdateMember={() => {}}
      onRemoveMember={() => {}}
      connected={false}
      haUrl=""
      calendars={[]}
      onEnterFocusMode={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Display' }));
}

describe('hold-to-talk availability', () => {
  afterEach(() => {
    setPlatform('web');
    vi.unstubAllGlobals();
  });

  it('follows the saved voice button on web, iOS, and Android', () => {
    setPlatform('web');
    expect(holdToTalkAvailable()).toBe(true);
    expect(voiceAssistVisible(true)).toBe(true);
    expect(voiceAssistVisible(false)).toBe(false);

    setPlatform('ios');
    expect(holdToTalkAvailable()).toBe(true);
    expect(voiceAssistVisible(true)).toBe(true);
    expect(voiceAssistVisible(false)).toBe(false);

    setPlatform('android');
    expect(holdToTalkAvailable()).toBe(false);
    expect(voiceAssistVisible(true)).toBe(true);
    expect(voiceAssistVisible(false)).toBe(false);
  });

  it('hides hold-to-talk when the shell marker is present and Capacitor reports web', () => {
    setPlatform('web');
    expect(holdToTalkAvailable()).toBe(true);
    expect(holdToTalkAvailable({
      userAgent: `Mozilla/5.0 (Linux; Android 10; wv) AppleWebKit/537.36 ${ANDROID_SHELL_UA_TOKEN}`,
    })).toBe(false);
    expect(holdToTalkAvailable({ beaconAndroidShell: true, userAgent: 'Mozilla/5.0' })).toBe(false);
    expect(holdToTalkAvailable({ userAgent: 'Mozilla/5.0 (Linux; Android 10; wv)' })).toBe(true);
  });
});

describe('VoiceAssist buttons', () => {
  afterEach(() => {
    setPlatform('web');
    Reflect.deleteProperty(window, 'SpeechRecognition');
    Reflect.deleteProperty(window, 'webkitSpeechRecognition');
  });

  it('shows the mic and the keyboard on web when the voice button is on', () => {
    setPlatform('web');
    installSpeechRecognition();
    renderAssist(true);

    expect(screen.getByRole('button', { name: 'Hold to talk' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Type a command' })).toBeInTheDocument();
  });

  it('shows the keyboard but not the mic on Android when the voice button is on', () => {
    setPlatform('android');
    installSpeechRecognition();
    renderAssist(true);

    expect(screen.queryByRole('button', { name: 'Hold to talk' })).toBeNull();
    const keyboard = screen.getByRole('button', { name: 'Type a command' });
    fireEvent.click(keyboard);
    const input = screen.getByRole('textbox', { name: 'Type a command' });
    fireEvent.change(input, { target: { value: 'mark dishes as done' } });

    expect(input).toHaveValue('mark dishes as done');
    expect(FakeRecognition.constructed).toBe(0);
  });

  it('shows nothing on Android when the voice button is off', () => {
    setPlatform('android');
    installSpeechRecognition();
    renderAssist(false);

    expect(screen.queryByRole('button', { name: 'Hold to talk' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Type a command' })).toBeNull();
    expect(FakeRecognition.constructed).toBe(0);
  });

  it('starts speech recognition only when the mic is held on web', () => {
    setPlatform('web');
    installSpeechRecognition();
    renderAssist();

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Hold to talk' }), { button: 0 });
    expect(FakeRecognition.constructed).toBe(1);
  });
});

describe('voice button setting', () => {
  afterEach(() => {
    setPlatform('web');
  });

  it('shows the hold-to-talk setting on web', () => {
    setPlatform('web');
    renderDisplaySettings();
    expect(screen.getByText('Voice button')).toBeInTheDocument();
    expect(screen.queryByText('Assist button')).toBeNull();
    expect(screen.getByText('Magic Import')).toBeInTheDocument();
  });

  it('shows the type-a-command setting on Android without mentioning hold-to-talk', () => {
    setPlatform('android');
    renderDisplaySettings();
    expect(screen.getByText('Assist button')).toBeInTheDocument();
    expect(screen.getByText('Show a button to type commands to Home Assistant Assist.')).toBeInTheDocument();
    expect(screen.queryByText('Voice button')).toBeNull();
    expect(screen.queryByText(/hold-to-talk/i)).toBeNull();
    expect(screen.queryByText(/mic/i)).toBeNull();
    expect(screen.getByText('Magic Import')).toBeInTheDocument();
  });
});
