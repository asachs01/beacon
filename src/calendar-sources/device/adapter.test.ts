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
      seriesStartMs: Date.parse('2026-04-01T16:00:00'),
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
          seriesStartMs: Date.parse('2026-04-01T16:00:00'),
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

    await source.deleteEvent?.(toDeviceCalendarId('cal-writable'), 'device-ev:ev-occ:9999', {
      scope: 'all',
      seriesMasterId: 'ev-master',
    });
    expect(vi.mocked(bridge.deleteEvent).mock.calls.at(-1)?.[0]).toEqual({
      id: 'ev-master',
      span: 1,
    });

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
    const arg = vi.mocked(bridge.modifyEvent).mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(arg).not.toHaveProperty('calendarId');
    expect(arg).not.toHaveProperty('attendees');
    expect(arg).not.toHaveProperty('alerts');
  });

  it('edits one-off events in place without relocating or clearing guests/reminders', async () => {
    const bridge = makeBridge();
    const source = createDeviceCalendarSource(bridge, async () => settings);
    await source.updateEvent?.(
      toDeviceCalendarId('cal-writable'),
      'device-ev:ev-1:1000',
      {
        summary: 'Soccer renamed',
        description: 'Bring ball',
        location: 'Field 2',
        start_date_time: '2026-04-01T16:30:00',
        end_date_time: '2026-04-01T17:30:00',
      },
    );
    expect(bridge.createEvent).not.toHaveBeenCalled();
    expect(bridge.deleteEvent).not.toHaveBeenCalled();
    expect(bridge.modifyEvent).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(bridge.modifyEvent).mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg).toEqual(expect.objectContaining({
      id: 'ev-1',
      title: 'Soccer renamed',
      description: 'Bring ball',
      location: 'Field 2',
      startMs: Date.parse('2026-04-01T16:30:00'),
      endMs: Date.parse('2026-04-01T17:30:00'),
      span: 0,
    }));
    // Field-level modify must omit calendar reassignment and unread guest/reminder fields
    // so EventKit / CalendarContract keep existing attendees and alarms.
    expect(arg).not.toHaveProperty('calendarId');
    expect(arg).not.toHaveProperty('attendees');
    expect(arg).not.toHaveProperty('alerts');
  });

  it('anchors scope all to the series master with futureEvents span and time delta', async () => {
    const bridge = makeBridge();
    const source = createDeviceCalendarSource(bridge, async () => settings);
    const seriesStart = Date.parse('2026-04-01T16:00:00');
    const occurrenceStart = Date.parse('2026-04-15T16:00:00');
    await source.updateEvent?.(
      toDeviceCalendarId('cal-writable'),
      `device-ev:ev-occ:${occurrenceStart}`,
      {
        summary: 'Renamed series',
        // Occurrence moved 30 minutes later — master must shift by the same delta.
        start_date_time: '2026-04-15T16:30:00',
        end_date_time: '2026-04-15T17:30:00',
      },
      {
        scope: 'all',
        instanceStartMs: occurrenceStart,
        seriesMasterId: 'ev-master',
        seriesStartMs: seriesStart,
      },
    );
    expect(bridge.modifyEvent).toHaveBeenCalledWith({
      id: 'ev-master',
      title: 'Renamed series',
      description: undefined,
      location: undefined,
      startMs: Date.parse('2026-04-01T16:30:00'),
      endMs: Date.parse('2026-04-01T17:30:00'),
      allDay: false,
      // SERIES_ALL_SPAN = THIS_AND_FUTURE → iOS EKSpan.futureEvents on master.
      span: 1,
      recurrence: undefined,
    });
    const arg = vi.mocked(bridge.modifyEvent).mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(arg).not.toHaveProperty('instanceStartMs');
    expect(arg).not.toHaveProperty('calendarId');
    expect(arg).not.toHaveProperty('attendees');
    expect(arg).not.toHaveProperty('alerts');
  });

  it('rejects scope all time edits without seriesStartMs', async () => {
    const bridge = makeBridge();
    const source = createDeviceCalendarSource(bridge, async () => settings);
    await expect(
      source.updateEvent?.(
        toDeviceCalendarId('cal-writable'),
        'device-ev:ev-occ:1000',
        {
          summary: 'X',
          start_date_time: '2026-04-15T16:00:00',
          end_date_time: '2026-04-15T17:00:00',
        },
        { scope: 'all', instanceStartMs: 1000, seriesMasterId: 'ev-master' },
      ),
    ).rejects.toThrow(/series_start_required/);
  });

  it('does not watch the OS calendar until device calendars are enabled and granted', async () => {
    const startListening = vi.fn(async () => () => {});
    const flush = async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    };

    const disabled = createDeviceCalendarSource(
      makeBridge({ startListening }),
      async () => ({ ...settings, enabled: false }),
    );
    const stopDisabled = disabled.subscribe?.(() => {});
    await flush();
    expect(startListening).not.toHaveBeenCalled();
    stopDisabled?.();

    const denied = createDeviceCalendarSource(
      makeBridge({ startListening, checkAccess: async () => 'prompt' }),
      async () => settings,
    );
    const stopDenied = denied.subscribe?.(() => {});
    await flush();
    expect(startListening).not.toHaveBeenCalled();
    stopDenied?.();

    const ready = createDeviceCalendarSource(
      makeBridge({ startListening }),
      async () => settings,
    );
    const stopReady = ready.subscribe?.(() => {});
    await flush();
    expect(startListening).toHaveBeenCalledTimes(1);
    stopReady?.();
  });

  it('uses thisAndFuture span without retargeting the master id', async () => {
    const bridge = makeBridge();
    const source = createDeviceCalendarSource(bridge, async () => settings);
    await source.updateEvent?.(
      toDeviceCalendarId('cal-writable'),
      'device-ev:ev-occ:2000',
      {
        summary: 'From here on',
        start_date_time: '2026-04-15T16:00:00',
        end_date_time: '2026-04-15T17:00:00',
      },
      { scope: 'thisAndFuture', instanceStartMs: 2000, seriesMasterId: 'ev-master' },
    );
    expect(bridge.modifyEvent).toHaveBeenCalledWith(expect.objectContaining({
      id: 'ev-occ',
      instanceStartMs: 2000,
      span: 1,
      startMs: Date.parse('2026-04-15T16:00:00'),
    }));
  });
});
