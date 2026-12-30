import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeviceCalendarSource } from './adapter';
import type { DeviceCalendarNativeBridge, DeviceNativeCalendar, DeviceNativeEvent } from './native-bridge';
import type { DeviceCalendarSettings } from './settings';
import { toDeviceCalendarId } from '../types';

function makeBridge(overrides: Partial<DeviceCalendarNativeBridge> = {}): DeviceCalendarNativeBridge {
  const calendars: DeviceNativeCalendar[] = [
    {
      id: 'cal-writable',
      title: 'Personal',
      color: '#3b82f6',
      readOnly: false,
      accountLabel: 'Google',
    },
    {
      id: 'cal-ro',
      title: 'Holidays',
      color: '#ef4444',
      readOnly: true,
      accountLabel: 'Google',
    },
  ];
  const events: DeviceNativeEvent[] = [
    {
      id: 'ev-1',
      calendarId: 'cal-writable',
      title: 'Soccer',
      description: null,
      location: null,
      startMs: Date.parse('2026-04-01T16:00:00'),
      endMs: Date.parse('2026-04-01T17:00:00'),
      allDay: false,
      timezone: null,
      isPartOfSeries: false,
      masterId: 'ev-1',
    },
  ];
  return {
    isAvailable: () => true,
    checkAccess: async () => 'granted',
    requestFullAccess: async () => 'granted',
    listCalendars: async () => calendars,
    listEvents: async () => events,
    createEvent: vi.fn(async () => 'ev-new'),
    modifyEvent: vi.fn(async () => undefined),
    deleteEvent: vi.fn(async () => undefined),
    startListening: async () => () => {},
    ...overrides,
  };
}

describe('device calendar source adapter', () => {
  let settings: DeviceCalendarSettings;

  beforeEach(() => {
    settings = {
      enabled: true,
      selectedIds: ['cal-writable', 'cal-ro'],
      colorOverrides: {},
    };
  });

  it('returns nothing when disabled or permission is not full access', async () => {
    const bridge = makeBridge();
    const disabled = createDeviceCalendarSource(bridge, async () => ({ ...settings, enabled: false }));
    expect(await disabled.listCalendars()).toEqual([]);
    expect(await disabled.listEvents({ start: new Date(), end: new Date() })).toEqual([]);

    const writeOnly = createDeviceCalendarSource(
      makeBridge({ checkAccess: async () => 'writeOnly' }),
      async () => settings,
    );
    expect(await writeOnly.listCalendars()).toEqual([]);
  });

  it('lists only selected calendars and maps events without duplicates', async () => {
    const bridge = makeBridge({
      listEvents: async () => {
        const base = {
          id: 'ev-1',
          calendarId: 'cal-writable',
          title: 'Soccer',
          description: null,
          location: null,
          startMs: Date.parse('2026-04-01T16:00:00'),
          endMs: Date.parse('2026-04-01T17:00:00'),
          allDay: false,
          timezone: null,
          isPartOfSeries: false,
          masterId: 'ev-1',
        };
        return [base, { ...base }];
      },
    });
    const source = createDeviceCalendarSource(bridge, async () => settings);
    const cals = await source.listCalendars();
    expect(cals.map((c) => c.id)).toEqual([
      toDeviceCalendarId('cal-writable'),
      toDeviceCalendarId('cal-ro'),
    ]);
    expect(cals[1].readOnly).toBe(true);

    const events = await source.listEvents({
      start: new Date('2026-04-01'),
      end: new Date('2026-04-02'),
    });
    expect(events).toHaveLength(1);
    expect(events[0].title).toBe('Soccer');
    expect(events[0].sourceKind).toBe('device');
  });

  it('refuses writes to read-only calendars', async () => {
    const bridge = makeBridge();
    const source = createDeviceCalendarSource(bridge, async () => settings);
    await expect(source.createEvent?.(toDeviceCalendarId('cal-ro'), {
      summary: 'Nope',
      start_date_time: '2026-04-01T10:00:00',
      end_date_time: '2026-04-01T11:00:00',
    })).rejects.toThrow('calendar_read_only');
  });

  it('creates on writable calendars and scopes recurring deletes', async () => {
    const bridge = makeBridge();
    const source = createDeviceCalendarSource(bridge, async () => settings);
    await source.createEvent?.(toDeviceCalendarId('cal-writable'), {
      summary: 'New',
      start_date_time: '2026-04-01T10:00:00',
      end_date_time: '2026-04-01T11:00:00',
    });
    expect(bridge.createEvent).toHaveBeenCalled();

    await source.deleteEvent?.(toDeviceCalendarId('cal-writable'), 'device-ev:ev-1:1000', {
      scope: 'all',
    });
    expect(bridge.deleteEvent).toHaveBeenCalledWith(expect.objectContaining({
      id: 'ev-1',
      span: 1,
    }));

    await source.deleteEvent?.(toDeviceCalendarId('cal-writable'), 'device-ev:ev-1:1000', {
      scope: 'this',
      instanceStartMs: 1000,
    });
    expect(bridge.deleteEvent).toHaveBeenCalledWith(expect.objectContaining({
      id: 'ev-1',
      instanceStartMs: 1000,
      span: 0,
    }));
  });

  it('requires an explicit scope path for series updates when provided', async () => {
    const bridge = makeBridge();
    const source = createDeviceCalendarSource(bridge, async () => settings);
    await source.updateEvent?.(
      toDeviceCalendarId('cal-writable'),
      'device-ev:ev-1:1000',
      {
        summary: 'Updated',
        start_date_time: '2026-04-01T10:00:00',
        end_date_time: '2026-04-01T11:00:00',
      },
      { scope: 'this', instanceStartMs: 1000 },
    );
    expect(bridge.modifyEvent).toHaveBeenCalledWith(expect.objectContaining({
      id: 'ev-1',
      span: 0,
      instanceStartMs: 1000,
    }));
  });
});
