import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from '../../fonts/selection';
import type { BeaconSettings } from '../../hooks/useSettings';
import type { FamilyMember } from '../../types/family';
import { SettingsView } from '../SettingsView';
import { DisplayScreenSaver } from '../ScreenSaver';
import { FocusSettingsOverlay } from './FocusSettingsOverlay';
import { FocusView } from './FocusView';

const baseSettings = {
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
  voiceButton: false,
  magicImport: false,
  magicImportUseHaAgent: false,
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

const sam: FamilyMember = {
  id: 'kid-1',
  name: 'Sam',
  avatar: '👦',
  color: '#3b82f6',
  role: 'child',
};

function seed(pin?: string) {
  localStorage.setItem('beacon_family_members', JSON.stringify([{ ...sam, pin }]));
  localStorage.setItem('beacon_display_member', 'kid-1');
}

function unlockFromClock() {
  const clock = screen.getByRole('button', { name: 'Clock' });
  for (let i = 0; i < 5; i += 1) fireEvent.click(clock);
}

/** Mirrors App's Kid Display branch: FocusView stays mounted under Settings. */
function KidDisplayHost({ pin }: { pin?: string }) {
  const [settings, setSettings] = useState(baseSettings);
  const [focusMemberId, setFocusMemberId] = useState<string | null>('kid-1');
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (!focusMemberId) {
    return <div>Main dashboard</div>;
  }

  return (
    <>
      <FocusView
        memberId={focusMemberId}
        settings={settings}
        onExit={() => {
          localStorage.removeItem('beacon_display_member');
          setFocusMemberId(null);
          setSettingsOpen(false);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        settingsOpen={settingsOpen}
      />
      {settingsOpen ? (
        <FocusSettingsOverlay onClose={() => setSettingsOpen(false)}>
          <SettingsView
            settings={settings}
            onUpdateSettings={(patch) => setSettings((current) => ({ ...current, ...patch }))}
            onResetSettings={() => {}}
            onExportSettings={() => ''}
            onImportSettings={() => {}}
            onClearLocalStorage={() => {}}
            fontStatus={{ headingFellBack: false, bodyFellBack: false }}
            members={[{ ...sam, pin }]}
            onAddMember={() => {}}
            onUpdateMember={() => {}}
            onRemoveMember={() => {}}
            connected={false}
            haUrl=""
            calendars={[]}
            onEnterFocusMode={() => {}}
          />
        </FocusSettingsOverlay>
      ) : null}
      <DisplayScreenSaver settings={settings} suppressed={settingsOpen} />
      <output data-testid="focus-member">{focusMemberId}</output>
      <output data-testid="screensaver-enabled">{String(settings.screenSaverEnabled)}</output>
    </>
  );
}

describe('Kid Display parent Settings', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { pin?: string };
      const ok = body.pin === '2468';
      return new Response(JSON.stringify({ ok }), { status: 200 });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens Settings in place and returns to the same Kid Display', () => {
    seed();
    render(<KidDisplayHost />);
    expect(screen.getByText('Sam')).toBeInTheDocument();

    unlockFromClock();
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }));

    expect(screen.getByRole('button', { name: 'Back to Kid Display' })).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
    expect(screen.getByTestId('focus-member')).toHaveTextContent('kid-1');
    expect(localStorage.getItem('beacon_display_member')).toBe('kid-1');
    expect(screen.queryByText('Main dashboard')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back to Kid Display' }));
    expect(screen.queryByRole('button', { name: 'Back to Kid Display' })).not.toBeInTheDocument();
    expect(screen.getByText('Sam')).toBeInTheDocument();
    expect(screen.getByTestId('focus-member')).toHaveTextContent('kid-1');
    expect(localStorage.getItem('beacon_display_member')).toBe('kid-1');
  });

  it('applies Display changes immediately and keeps Kid Display assigned', () => {
    seed();
    render(<KidDisplayHost />);
    unlockFromClock();
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));

    const saverRow = screen.getByText('Screen Saver').closest('.settings-row');
    const saver = saverRow?.querySelector('input[type="checkbox"]');
    expect(saver).toBeTruthy();
    expect(saver).not.toBeChecked();
    fireEvent.click(saver!);
    expect(screen.getByTestId('screensaver-enabled')).toHaveTextContent('true');

    fireEvent.click(screen.getByRole('button', { name: 'Back to Kid Display' }));
    expect(screen.getByText('Sam')).toBeInTheDocument();
    expect(screen.getByTestId('screensaver-enabled')).toHaveTextContent('true');
    expect(localStorage.getItem('beacon_display_member')).toBe('kid-1');
  });

  it('still exits Kid Display from the parent menu', () => {
    seed();
    render(<KidDisplayHost />);
    unlockFromClock();
    fireEvent.click(screen.getByRole('button', { name: 'Exit Kid Display' }));
    expect(screen.getByText('Main dashboard')).toBeInTheDocument();
    expect(localStorage.getItem('beacon_display_member')).toBeNull();
  });
});
