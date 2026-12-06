import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { FamilyFilter } from '../components/FamilyFilter';
import type { CalendarInfo } from '../types';
import { resetRuntimeConfigCache } from '../config';
import { useSettings } from './useSettings';
import {
  CALENDAR_VIEW_FILTER_KEY,
  migrateCalendarViewFilter,
  useCalendarViewFilter,
} from './useCalendarViewFilter';

const calendars: CalendarInfo[] = [
  { id: 'cal-mom', name: 'Mom', color: '#10b981' },
  { id: 'cal-dad', name: 'Dad', color: '#8b5cf6' },
  { id: 'cal-school', name: 'School', color: '#f97316' },
];

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function MigratedPills() {
  const { settings, loaded } = useSettings();
  const { hiddenCalendars } = useCalendarViewFilter(loaded);
  if (!loaded) return null;
  return (
    <FamilyFilter
      calendars={calendars}
      hiddenCalendars={hiddenCalendars}
      permanentlyHiddenCalendars={settings.permanentlyHiddenCalendars}
      onToggle={() => {}}
    />
  );
}

describe('calendar view filter migration', () => {
  afterEach(() => {
    delete window.__BEACON_CONFIG__;
    resetRuntimeConfigCache();
    vi.restoreAllMocks();
  });

  it('moves permanently hidden calendars into the view filter once', () => {
    const once = migrateCalendarViewFilter(['cal-mom', 'cal-mom', 'cal-school'], ['cal-dad'], 0);
    expect(once.changed).toBe(true);
    expect(once.permanentlyHiddenCalendars).toEqual([]);
    expect(once.viewHiddenIds).toEqual(['cal-dad', 'cal-mom', 'cal-school']);
    expect(once.migrationVersion).toBe(1);

    const twice = migrateCalendarViewFilter(['cal-new'], once.viewHiddenIds, once.migrationVersion);
    expect(twice.changed).toBe(false);
    expect(twice.permanentlyHiddenCalendars).toEqual(['cal-new']);
    expect(twice.viewHiddenIds).toEqual(['cal-dad', 'cal-mom', 'cal-school']);
  });

  it('renders the moved calendars as grayed pills', async () => {
    localStorage.setItem('beacon-settings', JSON.stringify({
      permanentlyHiddenCalendars: ['cal-mom', 'cal-school'],
    }));

    render(<MigratedPills />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Mom' })).toHaveClass('filter-pill--hidden');
    });
    const mom = screen.getByRole('button', { name: 'Mom' });
    const school = screen.getByRole('button', { name: 'School' });
    expect(mom).toHaveAttribute('aria-pressed', 'false');
    expect(school).toHaveClass('filter-pill--hidden');
    expect(screen.getByRole('button', { name: 'Dad' })).toHaveClass('filter-pill--active');

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('beacon-settings') ?? '{}') as {
        permanentlyHiddenCalendars: string[];
        calendarViewFilterMigration: number;
      };
      expect(stored.permanentlyHiddenCalendars).toEqual([]);
      expect(stored.calendarViewFilterMigration).toBe(1);
    });
    expect(JSON.parse(localStorage.getItem(CALENDAR_VIEW_FILTER_KEY) ?? '{}').hiddenCalendarIds)
      .toEqual(['cal-mom', 'cal-school']);
  });

  it('keeps a Settings hide made after the migration across a reload', async () => {
    localStorage.setItem('beacon-settings', JSON.stringify({
      permanentlyHiddenCalendars: ['cal-mom', 'cal-school'],
    }));

    const first = renderHook(() => useSettings());
    await waitFor(() => expect(first.result.current.loaded).toBe(true));
    expect(first.result.current.settings.permanentlyHiddenCalendars).toEqual([]);
    expect(first.result.current.settings.calendarViewFilterMigration).toBe(1);

    act(() => {
      first.result.current.updateSettings({ permanentlyHiddenCalendars: ['cal-dad'] });
    });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('beacon-settings') ?? '{}') as {
        permanentlyHiddenCalendars: string[];
        calendarViewFilterMigration: number;
      };
      expect(stored.permanentlyHiddenCalendars).toEqual(['cal-dad']);
      expect(stored.calendarViewFilterMigration).toBe(1);
    });
    first.unmount();

    const second = renderHook(() => useSettings());
    await waitFor(() => expect(second.result.current.loaded).toBe(true));
    expect(second.result.current.settings.permanentlyHiddenCalendars).toEqual(['cal-dad']);
    expect(second.result.current.settings.calendarViewFilterMigration).toBe(1);
    expect(JSON.parse(localStorage.getItem(CALENDAR_VIEW_FILTER_KEY) ?? '{}').hiddenCalendarIds)
      .toEqual(['cal-mom', 'cal-school']);

    render(
      <FamilyFilter
        calendars={calendars}
        hiddenCalendars={new Set(['cal-mom', 'cal-school'])}
        permanentlyHiddenCalendars={second.result.current.settings.permanentlyHiddenCalendars}
        onToggle={() => {}}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Dad' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mom' })).toHaveClass('filter-pill--hidden');
    expect(screen.getByRole('button', { name: 'School' })).toHaveClass('filter-pill--hidden');
  });

  it('adopts a server copy that already migrated instead of clearing a later Settings hide', async () => {
    window.__BEACON_CONFIG__ = {};
    resetRuntimeConfigCache();
    let settingsReads = 0;
    const viewFilterWrites: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('beacon-calendar-view-filter') && method === 'PUT') {
        viewFilterWrites.push(JSON.parse(String(init?.body ?? 'null')));
        return jsonResponse(null);
      }
      if (url.includes('beacon-settings') && method === 'GET') {
        settingsReads += 1;
        if (settingsReads === 1) {
          return jsonResponse({
            permanentlyHiddenCalendars: ['cal-mom'],
            familyName: 'Sachs',
          });
        }
        return jsonResponse({
          permanentlyHiddenCalendars: ['cal-school'],
          calendarViewFilterMigration: 1,
          familyName: 'Sachs',
        });
      }
      return jsonResponse(null);
    });

    const { result } = renderHook(() => useSettings());
    await waitFor(() => expect(result.current.loaded).toBe(true));

    expect(settingsReads).toBeGreaterThanOrEqual(2);
    expect(result.current.settings.permanentlyHiddenCalendars).toEqual(['cal-school']);
    expect(result.current.settings.calendarViewFilterMigration).toBe(1);
    expect(result.current.settings.familyName).toBe('Sachs');
    expect(viewFilterWrites).toEqual([]);
    expect(localStorage.getItem(CALENDAR_VIEW_FILTER_KEY)).toBeNull();
  });
});
