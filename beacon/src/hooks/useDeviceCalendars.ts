import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { CalendarEvent, CalendarInfo } from '../types';
import {
  createDeviceCalendarSource,
  getDeviceCalendarAccess,
  listAllDeviceCalendars,
  requestDeviceCalendarAccess,
} from '../calendar-sources/device/adapter';
import type { DeviceAccessStatus } from '../calendar-sources/device/native-bridge';
import {
  loadDeviceCalendarSettings,
  loadDeviceCalendarSettingsSync,
  saveDeviceCalendarSettings,
  type DeviceCalendarSettings,
} from '../calendar-sources/device/settings';
import type { EventMutationInput, EventMutationOptions } from '../calendar-sources/types';
import { nativeIdFromDeviceCalendarId } from '../calendar-sources/types';
import { isOnDeviceMode } from '../on-device/mode';
import { isNative } from '../native';

const DEFAULT_RANGE_DAYS_PAST = 45;
const DEFAULT_RANGE_DAYS_FUTURE = 120;

function defaultRange(): { start: Date; end: Date } {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - DEFAULT_RANGE_DAYS_PAST);
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + DEFAULT_RANGE_DAYS_FUTURE);
  return { start, end };
}

export interface DeviceCalendarControls {
  available: boolean;
  settings: DeviceCalendarSettings;
  access: DeviceAccessStatus;
  calendars: CalendarInfo[];
  /** All device calendars for the picker (not only selected). */
  availableCalendars: CalendarInfo[];
  events: CalendarEvent[];
  refreshing: boolean;
  enable: () => Promise<DeviceAccessStatus>;
  disable: () => Promise<void>;
  setSelectedIds: (nativeIds: string[]) => Promise<void>;
  setColor: (nativeId: string, color: string) => Promise<void>;
  refresh: () => Promise<void>;
  createEvent: (calendarId: string, data: EventMutationInput) => Promise<void>;
  updateEvent: (
    calendarId: string,
    eventId: string,
    data: EventMutationInput,
    options?: EventMutationOptions,
  ) => Promise<void>;
  deleteEvent: (
    calendarId: string,
    eventId: string,
    options?: EventMutationOptions,
  ) => Promise<void>;
}

/**
 * On-device OS calendars. Active only in on-device mode inside a Capacitor shell.
 * Web / HA add-on builds get a inert stub.
 */
export function useDeviceCalendars(
  enabled = isOnDeviceMode() && isNative(),
): DeviceCalendarControls {
  const source = useMemo(() => createDeviceCalendarSource(), []);
  const [settings, setSettings] = useState<DeviceCalendarSettings>(() =>
    enabled ? loadDeviceCalendarSettingsSync() : { enabled: false, selectedIds: [], colorOverrides: {} },
  );
  const [access, setAccess] = useState<DeviceAccessStatus>(enabled ? 'prompt' : 'unavailable');
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [availableCalendars, setAvailableCalendars] = useState<CalendarInfo[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const rangeRef = useRef(defaultRange());

  const refresh = useCallback(async () => {
    if (!enabled) {
      setCalendars([]);
      setAvailableCalendars([]);
      setEvents([]);
      setAccess('unavailable');
      return;
    }
    setRefreshing(true);
    try {
      const nextSettings = await loadDeviceCalendarSettings();
      setSettings(nextSettings);
      const status = await getDeviceCalendarAccess();
      setAccess(status);

      if (!nextSettings.enabled || status !== 'granted') {
        setCalendars([]);
        setAvailableCalendars(status === 'granted' ? await listAllDeviceCalendars() : []);
        setEvents([]);
        return;
      }

      const [listed, all, listedEvents] = await Promise.all([
        source.listCalendars(),
        listAllDeviceCalendars(),
        source.listEvents(rangeRef.current),
      ]);
      setCalendars(listed);
      setAvailableCalendars(all);
      setEvents(listedEvents);
    } finally {
      setRefreshing(false);
    }
  }, [enabled, source]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  // Refresh when the app becomes visible / resumes.
  useEffect(() => {
    if (!enabled) return;
    const onVisibility = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);

    let appHandle: { remove: () => Promise<void> } | undefined;
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void refresh();
      }).then((handle) => {
        appHandle = handle;
      });
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      void appHandle?.remove();
    };
  }, [enabled, refresh]);

  // Watch the OS calendar only after the opt-in toggle and a full grant.
  // Starting the observer on launch touches the calendar provider before the
  // user has allowed it, and the failed provider call delays the first IME resize.
  useEffect(() => {
    if (!enabled || !settings.enabled || access !== 'granted') return;
    const unsub = source.subscribe?.(() => {
      void refresh();
    });
    return () => {
      unsub?.();
    };
  }, [enabled, settings.enabled, access, refresh, source]);

  const enable = useCallback(async () => {
    const status = await requestDeviceCalendarAccess();
    setAccess(status);
    const next: DeviceCalendarSettings = {
      ...(await loadDeviceCalendarSettings()),
      enabled: status === 'granted',
    };
    // On first grant with no selection, select all writable calendars.
    if (status === 'granted' && next.selectedIds.length === 0) {
      const all = await listAllDeviceCalendars();
      next.selectedIds = all
        .map((c) => nativeIdFromDeviceCalendarId(c.id))
        .filter((id): id is string => !!id);
    }
    await saveDeviceCalendarSettings(next);
    setSettings(next);
    await refresh();
    return status;
  }, [refresh]);

  const disable = useCallback(async () => {
    const next = { ...(await loadDeviceCalendarSettings()), enabled: false };
    await saveDeviceCalendarSettings(next);
    setSettings(next);
    setCalendars([]);
    setEvents([]);
  }, []);

  const setSelectedIds = useCallback(async (nativeIds: string[]) => {
    const next = {
      ...(await loadDeviceCalendarSettings()),
      selectedIds: [...new Set(nativeIds.filter(Boolean))],
    };
    await saveDeviceCalendarSettings(next);
    setSettings(next);
    await refresh();
  }, [refresh]);

  const setColor = useCallback(async (nativeId: string, color: string) => {
    const current = await loadDeviceCalendarSettings();
    const next = {
      ...current,
      colorOverrides: { ...current.colorOverrides, [nativeId]: color },
    };
    await saveDeviceCalendarSettings(next);
    setSettings(next);
    await refresh();
  }, [refresh]);

  const createEvent = useCallback(async (calendarId: string, data: EventMutationInput) => {
    await source.createEvent?.(calendarId, data);
    await refresh();
  }, [source, refresh]);

  const updateEvent = useCallback(async (
    calendarId: string,
    eventId: string,
    data: EventMutationInput,
    options?: EventMutationOptions,
  ) => {
    await source.updateEvent?.(calendarId, eventId, data, options);
    await refresh();
  }, [source, refresh]);

  const deleteEvent = useCallback(async (
    calendarId: string,
    eventId: string,
    options?: EventMutationOptions,
  ) => {
    await source.deleteEvent?.(calendarId, eventId, options);
    await refresh();
  }, [source, refresh]);

  return {
    available: enabled && Capacitor.isNativePlatform(),
    settings,
    access,
    calendars,
    availableCalendars,
    events,
    refreshing,
    enable,
    disable,
    setSelectedIds,
    setColor,
    refresh,
    createEvent,
    updateEvent,
    deleteEvent,
  };
}
