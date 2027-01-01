import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from '../fonts/selection';
import type { BeaconSettings } from '../hooks/useSettings';
import type { FamilyMember } from '../types/family';
import { DailyResetTimeField } from './DailyResetTimeField';
import { SettingsView } from './SettingsView';

function Harness({ initial = '00:00' }: { initial?: string }) {
  const [saved, setSaved] = useState(initial);
  return (
    <>
      <label htmlFor="chores-reset-time">Daily Reset Time</label>
      <DailyResetTimeField id="chores-reset-time" value={saved} onChange={setSaved} />
      <output data-testid="saved">{saved}</output>
    </>
  );
}

describe('Daily Reset Time field', () => {
  it('saves a valid HH:mm value', () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Daily Reset Time'), { target: { value: '03:00' } });
    expect(screen.getByTestId('saved')).toHaveTextContent('03:00');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an inline error and does not save an invalid value', () => {
    const onChange = vi.fn();
    render(<DailyResetTimeField id="chores-reset-time" value="04:00" onChange={onChange} />);
    const input = screen.getByLabelText('Daily Reset Time');

    for (const value of ['', '24:00', 'morning', '3:00']) {
      fireEvent.change(input, { target: { value } });
      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('Enter a time as HH:mm, from 00:00 to 23:59.');
      expect(input).toHaveAttribute('aria-invalid', 'true');
    }

    expect(input).toHaveValue('3:00');
  });

  it('shows the error for an already stored invalid value without rewriting it', () => {
    const onChange = vi.fn();
    render(<DailyResetTimeField id="chores-reset-time" value="morning" onChange={onChange} />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});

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
  mealieSkipDuplicates: false,
  hiddenMenuMealTypes: [],
  hiddenMealsPageMealTypes: [],
  mealTypeLabels: {},
  defaultGroceryList: '',
  groceryListIds: [],
  shoppingEntity: '',
  musicDefaultPlayer: '',
  photoDirectory: '/media/beacon/photos',
  photoInterval: 30,
  photoTransition: 'fade',
  showWeatherOnPhotos: false,
  homeSensorsEnabled: false,
  homeSensors: [],
  dashboardLayout: 'default',
  advancedDashboard: false,
  hideDashboardSidebar: false,
  dashboardEditAccess: 'open',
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
  personalFocusEnabled: true,
  personalFocusIdleMinutes: 2,
} satisfies BeaconSettings;

describe('Settings → Chores → Daily Reset Time', () => {
  it('blocks an invalid time from the chores settings screen and saves a valid one', () => {
    const onUpdateSettings = vi.fn();
    render(
      <SettingsView
        settings={settings}
        onUpdateSettings={onUpdateSettings}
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

    fireEvent.click(screen.getByRole('button', { name: 'Chores' }));
    const input = screen.getByLabelText('Daily Reset Time');

    fireEvent.change(input, { target: { value: '24:00' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a time as HH:mm, from 00:00 to 23:59.');
    expect(onUpdateSettings).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '03:00' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onUpdateSettings).toHaveBeenCalledWith({ choresResetTime: '03:00' });
  });
});

function renderSettings(members: FamilyMember[] = []) {
  const onUpdateSettings = vi.fn();
  const onUpdateMember = vi.fn();
  const onAddMember = vi.fn();
  render(
    <SettingsView
      settings={settings}
      onUpdateSettings={onUpdateSettings}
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
  return { onUpdateSettings, onUpdateMember, onAddMember };
}

describe('Settings → Display → Guest PIN', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects a guest PIN that the server says matches a family member PIN', async () => {
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { pin?: string };
      const ok = body.pin === '1234';
      return new Response(JSON.stringify({ ok }), { status: 200 });
    });
    const { onUpdateSettings } = renderSettings([{
      id: 'ada',
      name: 'Ada',
      avatar: '👧',
      color: '#3b82f6',
      role: 'child',
      hasPin: true,
    }]);

    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    const input = screen.getByLabelText('Guest PIN');
    fireEvent.change(input, { target: { value: '1234' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('That PIN belongs to a family member. Choose a different guest PIN.');
    expect(onUpdateSettings).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '9876' } });
    await waitFor(() => expect(onUpdateSettings).toHaveBeenCalledWith({ guestPin: '9876' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not save a guest PIN when Beacon cannot be reached', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    const { onUpdateSettings } = renderSettings([{
      id: 'ada',
      name: 'Ada',
      avatar: '👧',
      color: '#3b82f6',
      role: 'child',
      pin: '1234',
      hasPin: true,
    }]);

    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    fireEvent.change(screen.getByLabelText('Guest PIN'), { target: { value: '1234' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Can\'t reach Beacon. Check the connection and try again.');
    expect(onUpdateSettings).not.toHaveBeenCalled();
  });
});

describe('Settings → Family → member PIN', () => {
  const ada = {
    id: 'ada',
    name: 'Ada',
    avatar: '👧',
    color: '#3b82f6',
    role: 'child' as const,
    hasPin: true,
    pin: '1234',
  };

  it('does not prefill a stored PIN and can change or remove it', async () => {
    const { onUpdateMember } = renderSettings([ada]);
    fireEvent.click(screen.getByRole('button', { name: 'Family Members' }));
    expect(screen.getByText(/PIN set/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Ada' }));

    expect(screen.getAllByText('PIN set').length).toBeGreaterThan(0);
    expect(screen.queryByLabelText('Family PIN')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('1234')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(onUpdateMember).toHaveBeenCalledWith('ada', expect.any(Object));
    expect(onUpdateMember.mock.calls.at(-1)?.[1]).not.toHaveProperty('pin');

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Ada' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    const input = screen.getByLabelText('Family PIN');
    expect(input).toHaveValue('');
    fireEvent.change(input, { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(onUpdateMember).toHaveBeenCalledWith('ada', expect.objectContaining({ pin: '654321' }));
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Ada' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByText('PIN set')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(onUpdateMember).toHaveBeenCalledWith('ada', expect.objectContaining({ pin: null }));
    });
  });
});

describe('Settings → About → Beacon add-on', () => {
  it('shows the connected add-on and disconnects only after confirmation', () => {
    const onDisconnectAddon = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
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
        connected
        haUrl="http://homeassistant.local:8123"
        addonUrl="http://homeassistant.local:3000"
        onDisconnectAddon={onDisconnectAddon}
        calendars={[]}
        onEnterFocusMode={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'About' }));
    expect(screen.getByText('http://homeassistant.local:3000')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect / switch mode' }));
    expect(onDisconnectAddon).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect / switch mode' }));
    expect(onDisconnectAddon).toHaveBeenCalledOnce();
    confirm.mockRestore();
  });

  it('renders privacy policy and terms of use links to the docs site', () => {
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
        connected
        haUrl="http://homeassistant.local:8123"
        calendars={[]}
        onEnterFocusMode={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'About' }));

    const privacy = screen.getByRole('link', { name: 'Privacy policy' });
    const terms = screen.getByRole('link', { name: 'Terms of use' });

    expect(privacy).toHaveAttribute('href', 'https://beaconfamily.app/docs/privacy/');
    expect(privacy).toHaveAttribute('target', '_blank');
    expect(privacy).toHaveAttribute('rel', 'noopener noreferrer');
    expect(terms).toHaveAttribute('href', 'https://beaconfamily.app/docs/terms/');
    expect(terms).toHaveAttribute('target', '_blank');
    expect(terms).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('says an http pairing stays on the built-in app', () => {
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
        connected
        haUrl="http://homeassistant.local:8123"
        addonUrl="http://192.168.1.20:3000"
        remoteUi={{
          enabled: true,
          usingBundledThisLaunch: false,
          insecurePairing: true,
          onChange: () => {},
        }}
        calendars={[]}
        onEnterFocusMode={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'About' }));
    expect(screen.getByText(/add-on on port 3443/)).toBeTruthy();
    expect(screen.getByText('This pairing is http, so this tablet keeps the built-in app.')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Load interface from the Beacon server' })).toBeChecked();
  });

  it('disables the server-interface toggle until the bridge is back', () => {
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
        connected
        haUrl="http://homeassistant.local:8123"
        addonUrl="https://homeassistant.local:3443"
        remoteUi={{
          enabled: false,
          paused: true,
          usingBundledThisLaunch: false,
          onChange: () => {},
        }}
        calendars={[]}
        onEnterFocusMode={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'About' }));
    expect(screen.getByText(/coming back in a later update/)).toBeTruthy();
    const toggle = screen.getByRole('checkbox', { name: 'Load interface from the Beacon server' });
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
  });
});
