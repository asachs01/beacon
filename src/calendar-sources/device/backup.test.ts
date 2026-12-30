import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { enterOnDeviceMode, exitOnDeviceMode } from '../../on-device/mode';
import {
  exportOnDeviceJsonState,
  importOnDeviceJsonState,
  loadOnDeviceData,
  ON_DEVICE_JSON_KEYS,
} from '../../on-device/store';
import { DEVICE_CALENDAR_SETTINGS_KEY, saveDeviceCalendarSettings } from './settings';

describe('device calendar backup handling', () => {
  beforeEach(() => {
    localStorage.clear();
    enterOnDeviceMode();
  });

  afterEach(() => {
    exitOnDeviceMode();
    localStorage.clear();
  });

  it('backs up preferences only and never an event cache key', async () => {
    expect(ON_DEVICE_JSON_KEYS).toContain(DEVICE_CALENDAR_SETTINGS_KEY);
    expect(ON_DEVICE_JSON_KEYS.some((k) => /device-calendar-events|device-cal-cache/i.test(k))).toBe(false);

    await saveDeviceCalendarSettings({
      enabled: true,
      selectedIds: ['cal-1'],
      colorOverrides: { 'cal-1': '#3b82f6' },
    });

    const snapshot = await exportOnDeviceJsonState();
    expect(snapshot[DEVICE_CALENDAR_SETTINGS_KEY]).toEqual({
      enabled: true,
      selectedIds: ['cal-1'],
      colorOverrides: { 'cal-1': '#3b82f6' },
    });
  });

  it('sanitizes imported device calendar preferences', async () => {
    await importOnDeviceJsonState({
      [DEVICE_CALENDAR_SETTINGS_KEY]: {
        enabled: true,
        selectedIds: ['ok', 12, '', null],
        colorOverrides: { ok: '#10b981', bad: 'red', also: '#fffffff' },
        events: [{ title: 'should never import' }],
      },
    });
    const saved = await loadOnDeviceData(DEVICE_CALENDAR_SETTINGS_KEY, null);
    expect(saved).toEqual({
      enabled: true,
      selectedIds: ['ok'],
      colorOverrides: { ok: '#10b981' },
    });
  });
});
