import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nContext, createI18n } from '../../i18n';
import { DirectCalendarSettings } from '../../components/DirectCalendarSettings';
import type { DirectCalendarControls } from '../../hooks/useDirectCalendars';
import { DEFAULT_DIRECT_CALENDAR_SETTINGS } from './settings';

function controls(partial: Partial<DirectCalendarControls> = {}): DirectCalendarControls {
  return {
    available: true,
    settings: DEFAULT_DIRECT_CALENDAR_SETTINGS,
    icloudConfigured: false,
    googleConfigured: false,
    microsoftConfigured: false,
    calendars: [],
    events: [],
    refreshing: false,
    error: null,
    reconnect: null,
    connectIcloud: vi.fn(),
    connectGoogle: vi.fn(),
    connectMicrosoft: vi.fn(),
    disconnect: vi.fn(),
    setSelectedIds: vi.fn(),
    setColor: vi.fn(),
    dismissDuplicateWarning: vi.fn(),
    refresh: vi.fn(),
    createEvent: vi.fn(),
    updateEvent: vi.fn(),
    deleteEvent: vi.fn(),
    ...partial,
  };
}

describe('DirectCalendarSettings', () => {
  it('hides the whole direct section when no provider is configured', () => {
    const { container } = render(
      <I18nContext.Provider value={createI18n('en')}>
        <DirectCalendarSettings direct={controls()} />
      </I18nContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText('iCloud Calendar')).toBeNull();
    expect(screen.queryByText('Google Calendar')).toBeNull();
    expect(screen.queryByText('Outlook / Microsoft 365')).toBeNull();
  });

  it('explains app-specific passwords when iCloud is gated on', () => {
    render(
      <I18nContext.Provider value={createI18n('en')}>
        <DirectCalendarSettings direct={controls({ icloudConfigured: true })} />
      </I18nContext.Provider>,
    );
    expect(screen.getAllByText(/app-specific password/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Your edits are saved to iCloud/i)).toBeInTheDocument();
    expect(screen.getByText(/Disconnecting deletes Beacon’s copy of the password on this device/i)).toBeInTheDocument();
    expect(screen.getByText(/remove that app-specific password in your Apple Account/i)).toBeInTheDocument();
    expect(screen.queryByText(/Beacon doesn't upload these events/i)).toBeNull();
    expect(screen.queryByText('Google Calendar')).toBeNull();
    expect(screen.queryByText('Outlook / Microsoft 365')).toBeNull();
  });

  it('shows Google connect only when the client ID is configured', () => {
    render(
      <I18nContext.Provider value={createI18n('en')}>
        <DirectCalendarSettings direct={controls({ googleConfigured: true })} />
      </I18nContext.Provider>,
    );
    expect(screen.queryByText('iCloud Calendar')).toBeNull();
    expect(screen.getByText('Google Calendar')).toBeInTheDocument();
    expect(screen.getByText(/Your edits are saved to Google Calendar/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect Google Calendar' })).toBeInTheDocument();
  });
});
