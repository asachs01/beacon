import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from '../fonts/selection';
import type { BeaconSettings } from '../hooks/useSettings';
import { SettingsView } from './SettingsView';

const settings = {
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
  screenSaverEnabled: true,
  screenSaverMode: 'clock',
  screenSaverPhotoFit: 'cover',
  screenSaverCameraEntity: '',
  screenSaverTiles: [],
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

function renderDisplay(overrides: Partial<Parameters<typeof SettingsView>[0]> = {}) {
  render(
    <SettingsView
      settings={settings}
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
      {...overrides}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Display' }));
}

describe('screensaver camera settings (#430)', () => {
  afterEach(() => {
    delete window.__BEACON_CONFIG__;
    localStorage.clear();
  });

  it('hides camera modes when there is no Beacon server', () => {
    renderDisplay();
    const mode = screen.getByLabelText('Screen Saver Mode');
    expect(mode).toHaveTextContent('Clock');
    expect(mode).not.toHaveTextContent('Camera');
    expect(screen.queryByLabelText('Camera entity')).not.toBeInTheDocument();
  });

  it('hides camera modes in on-device mode even if a Beacon config is present', () => {
    window.__BEACON_CONFIG__ = { family_name: 'Test' };
    renderDisplay({ onDeviceMode: true, haStatus: 'connected' });
    expect(screen.getByLabelText('Screen Saver Mode')).not.toHaveTextContent('Camera');
    expect(screen.queryByText('Screensaver tiles')).not.toBeInTheDocument();
  });

  it('offers camera modes when Beacon and Home Assistant are available', () => {
    window.__BEACON_CONFIG__ = { family_name: 'Test' };
    renderDisplay({ haStatus: 'connected', connected: true });
    const mode = screen.getByLabelText('Screen Saver Mode');
    expect(mode).toHaveTextContent('Camera');
    expect(mode).toHaveTextContent('Camera with clock');
    expect(screen.getByText('Screensaver tiles')).toBeInTheDocument();
    expect(screen.getAllByRole('combobox').length).toBeGreaterThan(3);
  });
});
