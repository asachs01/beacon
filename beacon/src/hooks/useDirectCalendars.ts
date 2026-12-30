import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { CalendarEvent, CalendarInfo } from '../types';
import { createICloudCalendarSource } from '../calendar-sources/direct/icloud/adapter';
import { createGoogleCalendarSource } from '../calendar-sources/direct/google-adapter';
import { createMicrosoftCalendarSource } from '../calendar-sources/direct/microsoft-adapter';
import {
  loadDirectCalendarSettings,
  loadDirectCalendarSettingsSync,
  saveDirectCalendarSettings,
  type DirectCalendarSettings,
} from '../calendar-sources/direct/settings';
import {
  vaultClearProvider,
  vaultSet,
  vaultSetAccountLabel,
} from '../calendar-sources/direct/vault';
import { clearDirectCache } from '../calendar-sources/direct/cache';
import { discoverICloudHome, ICloudAuthError } from '../calendar-sources/direct/icloud/client';
import { resumePendingOAuth, signInGoogle, signInMicrosoft } from '../calendar-sources/direct/oauth';
import {
  isAnyDirectCalendarProviderConfigured,
  isGoogleSignInConfigured,
  isIcloudSignInConfigured,
  isMicrosoftSignInConfigured,
} from '../calendar-sources/direct/config';
import { isDirectCalendarId, providerFromCalendarId, type DirectProvider } from '../calendar-sources/direct/ids';
import type { EventMutationInput, EventMutationOptions } from '../calendar-sources/types';
import { isOnDeviceMode } from '../on-device/mode';
import { isNative } from '../native';
import { safeErrorMessage } from '../calendar-sources/direct/redact';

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

export interface DirectCalendarControls {
  available: boolean;
  settings: DirectCalendarSettings;
  icloudConfigured: boolean;
  googleConfigured: boolean;
  microsoftConfigured: boolean;
  calendars: CalendarInfo[];
  events: CalendarEvent[];
  refreshing: boolean;
  error: string | null;
  reconnect: DirectProvider | null;
  connectIcloud: (email: string, password: string) => Promise<void>;
  connectGoogle: () => Promise<void>;
  connectMicrosoft: () => Promise<void>;
  disconnect: (provider: DirectProvider) => Promise<void>;
  setSelectedIds: (provider: DirectProvider, ids: string[]) => Promise<void>;
  setColor: (provider: DirectProvider, nativeId: string, color: string) => Promise<void>;
  dismissDuplicateWarning: (provider: DirectProvider) => Promise<void>;
  refresh: () => Promise<void>;
  createEvent: (calendarId: string, data: EventMutationInput) => Promise<void>;
  updateEvent: (
    calendarId: string,
    eventId: string,
    data: EventMutationInput,
    options?: EventMutationOptions,
  ) => Promise<void>;
  deleteEvent: (calendarId: string, eventId: string, options?: EventMutationOptions) => Promise<void>;
}

export function useDirectCalendars(
  enabled = isOnDeviceMode() && isNative(),
): DirectCalendarControls {
  const icloudConfigured = isIcloudSignInConfigured();
  const googleConfigured = isGoogleSignInConfigured();
  const microsoftConfigured = isMicrosoftSignInConfigured();
  const anyConfigured = isAnyDirectCalendarProviderConfigured();
  const active = enabled && anyConfigured;

  const icloud = useMemo(() => createICloudCalendarSource(), []);
  const google = useMemo(() => createGoogleCalendarSource(), []);
  const microsoft = useMemo(() => createMicrosoftCalendarSource(), []);
  const [settings, setSettings] = useState<DirectCalendarSettings>(() =>
    loadDirectCalendarSettingsSync(),
  );
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reconnect, setReconnect] = useState<DirectProvider | null>(null);
  const rangeRef = useRef(defaultRange());

  const sources = useMemo(() => ({ icloud, google, microsoft }), [icloud, google, microsoft]);

  const refresh = useCallback(async () => {
    if (!active) {
      setCalendars([]);
      setEvents([]);
      return;
    }
    setRefreshing(true);
    setError(null);
    try {
      const next = await loadDirectCalendarSettings();
      setSettings(next);
      const listed: CalendarInfo[] = [];
      const listedEvents: CalendarEvent[] = [];
      const providers: DirectProvider[] = ['icloud', 'google', 'microsoft'];
      for (const provider of providers) {
        if (provider === 'icloud' && !icloudConfigured) continue;
        if (provider === 'google' && !googleConfigured) continue;
        if (provider === 'microsoft' && !microsoftConfigured) continue;
        if (!next[provider].connected) continue;
        try {
          const cals = await sources[provider].listCalendars();
          const evs = await sources[provider].listEvents(rangeRef.current);
          listed.push(...cals);
          listedEvents.push(...evs);
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (
            err instanceof ICloudAuthError
            || msg === 'icloud_reconnect_required'
            || msg === 'oauth_reconnect_required'
          ) {
            setReconnect(provider);
            setError('reconnect');
          } else {
            setError(safeErrorMessage(err, 'direct_refresh_failed'));
          }
        }
      }
      setCalendars(listed);
      setEvents(listedEvents);
    } finally {
      setRefreshing(false);
    }
  }, [active, googleConfigured, icloudConfigured, microsoftConfigured, sources]);

  useEffect(() => {
    if (!active) return;
    const finish = (url?: string) => {
      void (async () => {
        try {
          await resumePendingOAuth(url);
          await refresh();
        } catch (err) {
          setError(safeErrorMessage(err, 'oauth_redirect_failed'));
          await refresh();
        }
      })();
    };
    finish();
    let urlHandle: { remove: () => Promise<void> } | undefined;
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appUrlOpen', (event) => {
        finish(event.url);
      }).then((h) => {
        urlHandle = h;
      });
    }
    return () => {
      void urlHandle?.remove();
    };
  }, [active, refresh]);

  useEffect(() => {
    if (!active) return;
    const onVisibility = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    let appHandle: { remove: () => Promise<void> } | undefined;
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void refresh();
      }).then((h) => {
        appHandle = h;
      });
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      void appHandle?.remove();
    };
  }, [active, refresh]);

  const persist = useCallback(async (next: DirectCalendarSettings) => {
    await saveDirectCalendarSettings(next);
    setSettings(next);
  }, []);

  const connectIcloud = useCallback(async (email: string, password: string) => {
    if (!icloudConfigured) throw new Error('icloud_not_configured');
    setError(null);
    await vaultSet('icloud.email', email.trim());
    await vaultSet('icloud.password', password);
    try {
      await discoverICloudHome();
    } catch (err) {
      await vaultClearProvider('icloud');
      throw err;
    }
    const current = await loadDirectCalendarSettings();
    const next = {
      ...current,
      icloud: {
        ...current.icloud,
        connected: true,
      },
    };
    await persist(next);
    setReconnect(null);
    await refresh();
  }, [icloudConfigured, persist, refresh]);

  const connectGoogle = useCallback(async () => {
    if (!googleConfigured) throw new Error('google_not_configured');
    await signInGoogle();
    await vaultSetAccountLabel('google', 'Google');
    const current = await loadDirectCalendarSettings();
    await persist({
      ...current,
      google: { ...current.google, connected: true },
    });
    setReconnect(null);
    await refresh();
  }, [googleConfigured, persist, refresh]);

  const connectMicrosoft = useCallback(async () => {
    if (!microsoftConfigured) throw new Error('microsoft_not_configured');
    await signInMicrosoft();
    await vaultSetAccountLabel('microsoft', 'Outlook');
    const current = await loadDirectCalendarSettings();
    await persist({
      ...current,
      microsoft: { ...current.microsoft, connected: true },
    });
    setReconnect(null);
    await refresh();
  }, [microsoftConfigured, persist, refresh]);

  const disconnect = useCallback(async (provider: DirectProvider) => {
    await vaultClearProvider(provider);
    clearDirectCache(provider);
    const current = await loadDirectCalendarSettings();
    await persist({
      ...current,
      [provider]: {
        connected: false,
        selectedIds: [],
        colorOverrides: {},
        hideDuplicateWarning: false,
      },
    });
    if (reconnect === provider) setReconnect(null);
    await refresh();
  }, [persist, reconnect, refresh]);

  const setSelectedIds = useCallback(async (provider: DirectProvider, ids: string[]) => {
    const current = await loadDirectCalendarSettings();
    await persist({
      ...current,
      [provider]: { ...current[provider], selectedIds: [...new Set(ids.filter(Boolean))] },
    });
    await refresh();
  }, [persist, refresh]);

  const setColor = useCallback(async (provider: DirectProvider, nativeId: string, color: string) => {
    const current = await loadDirectCalendarSettings();
    await persist({
      ...current,
      [provider]: {
        ...current[provider],
        colorOverrides: { ...current[provider].colorOverrides, [nativeId]: color },
      },
    });
    await refresh();
  }, [persist, refresh]);

  const dismissDuplicateWarning = useCallback(async (provider: DirectProvider) => {
    const current = await loadDirectCalendarSettings();
    await persist({
      ...current,
      [provider]: { ...current[provider], hideDuplicateWarning: true },
    });
  }, [persist]);

  const createEvent = useCallback(async (calendarId: string, data: EventMutationInput) => {
    const provider = providerFromCalendarId(calendarId);
    if (!provider) throw new Error('invalid_direct_calendar');
    await sources[provider].createEvent?.(calendarId, data);
    await refresh();
  }, [sources, refresh]);

  const updateEvent = useCallback(async (
    calendarId: string,
    eventId: string,
    data: EventMutationInput,
    options?: EventMutationOptions,
  ) => {
    const provider = providerFromCalendarId(calendarId);
    if (!provider) throw new Error('invalid_direct_calendar');
    await sources[provider].updateEvent?.(calendarId, eventId, data, options);
    await refresh();
  }, [sources, refresh]);

  const deleteEvent = useCallback(async (
    calendarId: string,
    eventId: string,
    options?: EventMutationOptions,
  ) => {
    const provider = providerFromCalendarId(calendarId);
    if (!provider) throw new Error('invalid_direct_calendar');
    await sources[provider].deleteEvent?.(calendarId, eventId, options);
    await refresh();
  }, [sources, refresh]);

  return {
    available: active,
    settings,
    icloudConfigured,
    googleConfigured,
    microsoftConfigured,
    calendars,
    events,
    refreshing,
    error,
    reconnect,
    connectIcloud,
    connectGoogle,
    connectMicrosoft,
    disconnect,
    setSelectedIds,
    setColor,
    dismissDuplicateWarning,
    refresh,
    createEvent,
    updateEvent,
    deleteEvent,
  };
}

export { isDirectCalendarId };
