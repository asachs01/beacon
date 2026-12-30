import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { I18nContext, createI18n } from '../../i18n';
import { OnDeviceSettings } from '../../components/OnDeviceSettings';
import type { DeviceCalendarControls } from '../../hooks/useDeviceCalendars';
import { toDeviceCalendarId } from '../types';

function wrap(ui: ReactElement) {
  return render(
    <I18nContext.Provider value={createI18n('en')}>
      {ui}
    </I18nContext.Provider>,
  );
}

function makeDeviceControls(partial: Partial<DeviceCalendarControls> = {}): DeviceCalendarControls {
  return {
    available: true,
    settings: { enabled: false, selectedIds: [], colorOverrides: {} },
    access: 'prompt',
    calendars: [],
    availableCalendars: [],
    events: [],
    refreshing: false,
    enable: vi.fn(async () => 'granted' as const),
    disable: vi.fn(async () => undefined),
    setSelectedIds: vi.fn(async () => undefined),
    setColor: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    createEvent: vi.fn(async () => undefined),
    updateEvent: vi.fn(async () => undefined),
    deleteEvent: vi.fn(async () => undefined),
    ...partial,
  };
}

describe('OnDeviceSettings device calendars', () => {
  it('offers enable when device calendars are available', async () => {
    const deviceCalendars = makeDeviceControls();
    wrap(<OnDeviceSettings deviceCalendars={deviceCalendars} />);
    expect(screen.getByText('Calendars on this device')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use device calendars' }));
    await waitFor(() => expect(deviceCalendars.enable).toHaveBeenCalled());
  });

  it('lists calendars for selection after opt-in and grant', () => {
    const deviceCalendars = makeDeviceControls({
      settings: { enabled: true, selectedIds: ['cal-1'], colorOverrides: {} },
      access: 'granted',
      availableCalendars: [
        {
          id: toDeviceCalendarId('cal-1'),
          name: 'Personal',
          color: '#3b82f6',
          readOnly: false,
          accountLabel: 'Google',
        },
        {
          id: toDeviceCalendarId('cal-2'),
          name: 'Holidays',
          color: '#ef4444',
          readOnly: true,
          accountLabel: 'Google',
        },
      ],
    });
    wrap(<OnDeviceSettings deviceCalendars={deviceCalendars} />);
    expect(screen.getByText('Personal')).toBeInTheDocument();
    expect(screen.getByText('Holidays')).toBeInTheDocument();
    expect(screen.getAllByText('Read-only').length).toBeGreaterThan(0);
  });

  it('explains write-only and denied access', () => {
    const writeOnly = makeDeviceControls({ access: 'writeOnly', settings: { enabled: true, selectedIds: [], colorOverrides: {} } });
    const { rerender } = wrap(<OnDeviceSettings deviceCalendars={writeOnly} />);
    expect(screen.getByText(/only allowed adding events/i)).toBeInTheDocument();

    const denied = makeDeviceControls({ access: 'denied' });
    rerender(
      <I18nContext.Provider value={createI18n('en')}>
        <OnDeviceSettings deviceCalendars={denied} />
      </I18nContext.Provider>,
    );
    expect(screen.getByText(/Calendar access is off/i)).toBeInTheDocument();
  });
});
