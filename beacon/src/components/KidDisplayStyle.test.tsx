import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from '../fonts/selection';
import type { BeaconSettings } from '../hooks/useSettings';
import type { FamilyMember } from '../types/family';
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
} as BeaconSettings;

const sam: FamilyMember = {
  id: 'sam',
  name: 'Sam',
  avatar: '🧒',
  color: '#22c55e',
  role: 'child',
};

function renderFamily(members: FamilyMember[]) {
  const onUpdateMember = vi.fn();
  const onAddMember = vi.fn();
  render(
    <SettingsView
      settings={settings}
      onUpdateSettings={() => {}}
      onResetSettings={() => {}}
      onExportSettings={() => ''}
      onImportSettings={() => {}}
      onClearLocalStorage={() => {}}
      fontStatus={{ headingFellBack: false, bodyFellBack: false }}
      members={members}
      onAddMember={onAddMember}
      onUpdateMember={onUpdateMember}
      onRemoveMember={() => {}}
      connected={false}
      haUrl=""
      calendars={[]}
      onEnterFocusMode={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Family Members' }));
  return { onUpdateMember, onAddMember };
}

describe('Kid display style setting', () => {
  it('defaults a member with no style to younger and saves older from the card', () => {
    const { onUpdateMember } = renderFamily([sam]);
    const group = screen.getByRole('group', { name: 'Kid display for Sam' });
    expect(screen.getByRole('button', { name: 'Younger' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Older' })).toHaveAttribute('aria-pressed', 'false');
    expect(group.compareDocumentPosition(screen.getByRole('button', { name: 'Routines for Sam' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Older' }));
    expect(onUpdateMember).toHaveBeenCalledWith('sam', { kidDisplayStyle: 'older' });
  });

  it('saves the style chosen on the edit form', () => {
    const { onUpdateMember } = renderFamily([{ ...sam, kidDisplayStyle: 'younger' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Sam' }));
    fireEvent.click(screen.getByRole('button', { name: 'Older' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(onUpdateMember).toHaveBeenCalledWith('sam', expect.objectContaining({
      name: 'Sam',
      kidDisplayStyle: 'older',
    }));
  });

  it('adds a new member as younger unless older is chosen', () => {
    const { onAddMember } = renderFamily([]);
    fireEvent.click(screen.getByRole('button', { name: '+ Add Member' }));
    fireEvent.change(screen.getByPlaceholderText('Family member name'), { target: { value: 'Riley' } });
    expect(screen.getByRole('button', { name: 'Younger' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Add Member' }));
    expect(onAddMember).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Riley',
      kidDisplayStyle: 'younger',
    }));
  });
});
