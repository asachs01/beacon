import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, renderHook } from '@testing-library/react';
import {
  CALENDAR_VIEW_FILTER_KEY,
  hiddenCalendarIdsForView,
  useCalendarViewFilter,
} from './useCalendarViewFilter';

describe('calendar view filter', () => {
  it('toggles a calendar off, keeps that choice, and does not write Settings hides', async () => {
    localStorage.setItem('beacon-settings', JSON.stringify({
      permanentlyHiddenCalendars: ['cal-school'],
    }));

    const { result } = renderHook(() => useCalendarViewFilter());
    act(() => result.current.toggleCalendar('cal-mom'));
    // A stored read that was already in flight must not undo the tap.
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.hiddenCalendars.has('cal-mom')).toBe(true);
    expect(JSON.parse(localStorage.getItem('beacon-settings')!).permanentlyHiddenCalendars)
      .toEqual(['cal-school']);
    expect(JSON.parse(localStorage.getItem(CALENDAR_VIEW_FILTER_KEY)!)).toEqual({
      hiddenCalendarIds: ['cal-mom'],
    });
  });

  it('toggles the same calendar back on', () => {
    const { result } = renderHook(() => useCalendarViewFilter());
    act(() => result.current.toggleCalendar('cal-mom'));
    act(() => result.current.toggleCalendar('cal-mom'));

    expect(result.current.hiddenCalendars.has('cal-mom')).toBe(false);
    expect(JSON.parse(localStorage.getItem(CALENDAR_VIEW_FILTER_KEY)!).hiddenCalendarIds)
      .toEqual([]);
  });

  it('restores the view filter on the next mount and ignores a polluted Settings list', () => {
    localStorage.setItem(CALENDAR_VIEW_FILTER_KEY, JSON.stringify({
      hiddenCalendarIds: ['cal-mom'],
    }));
    localStorage.setItem('beacon-settings', JSON.stringify({
      permanentlyHiddenCalendars: ['cal-school', 'cal-dad'],
    }));

    const { result } = renderHook(() => useCalendarViewFilter());

    expect([...result.current.hiddenCalendars]).toEqual(['cal-mom']);
    expect(JSON.parse(localStorage.getItem('beacon-settings')!).permanentlyHiddenCalendars)
      .toEqual(['cal-school', 'cal-dad']);
  });

  it('hides Settings calendars and view-toggled calendars together without copying either list', () => {
    const viewHidden = new Set(['cal-mom']);
    const permanent = ['cal-school'];

    expect([...hiddenCalendarIdsForView(viewHidden, permanent)].sort()).toEqual(['cal-mom', 'cal-school']);
    expect([...viewHidden]).toEqual(['cal-mom']);
    expect(permanent).toEqual(['cal-school']);
  });

  it('does not route pill taps through permanentlyHiddenCalendars', () => {
    const source = readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(source).toContain('useCalendarViewFilter');
    expect(source).not.toContain('updateSettings({ permanentlyHiddenCalendars');
    expect(source).not.toContain('setHiddenCalendars(new Set(settings.permanentlyHiddenCalendars))');
  });
});
