import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '../types';
import { needsDeviceEventDeleteConfirm } from './event-delete-confirm';

function event(partial: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'device-ev:1:1000',
    title: 'Practice',
    start: '2026-04-01T16:00:00',
    end: '2026-04-01T17:00:00',
    allDay: false,
    calendarId: 'device:a',
    calendarName: 'Personal',
    color: '#3b82f6',
    sourceKind: 'device',
    hasStableId: true,
    isPartOfSeries: false,
    ...partial,
  };
}

describe('needsDeviceEventDeleteConfirm', () => {
  it('requires confirm for one-time device events', () => {
    expect(needsDeviceEventDeleteConfirm(event())).toBe(true);
  });

  it('skips confirm for recurring device events (scope dialog is the confirm)', () => {
    expect(needsDeviceEventDeleteConfirm(event({ isPartOfSeries: true }))).toBe(false);
  });

  it('requires confirm for one-time signed-in events', () => {
    expect(needsDeviceEventDeleteConfirm(event({
      id: 'google-ev:1',
      calendarId: 'google:primary',
      sourceKind: 'google',
    }))).toBe(true);
    expect(needsDeviceEventDeleteConfirm(event({
      id: 'microsoft-ev:1',
      calendarId: 'microsoft:cal',
      sourceKind: 'microsoft',
      isPartOfSeries: true,
    }))).toBe(false);
  });

  it('skips confirm for non-device events', () => {
    expect(needsDeviceEventDeleteConfirm(event({
      id: 'local-1',
      calendarId: 'local:1',
      sourceKind: 'local',
    }))).toBe(false);
    expect(needsDeviceEventDeleteConfirm(event({
      id: 'ha-1',
      calendarId: 'calendar.family',
      sourceKind: 'ha',
    }))).toBe(false);
    expect(needsDeviceEventDeleteConfirm(null)).toBe(false);
  });
});
