import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadData, loadDataSync, saveData } from '../api/beacon-store';

/**
 * View-level calendar filter, stored the same way as the dashboard's saved
 * views: local cache plus the add-on data API. A pill tap writes here.
 * Settings → Calendar uses `permanentlyHiddenCalendars` and is a different
 * choice; a pill tap never writes that list.
 *
 * The first load after the upgrade moves every id already in
 * `permanentlyHiddenCalendars` into this filter and clears that list. The
 * migration version lives on the settings document so a later Settings hide
 * is saved with the flag and is not moved again.
 */
export const CALENDAR_VIEW_FILTER_KEY = 'beacon-calendar-view-filter';

/** Stored on settings. 1 means the one-time move has already run. */
export const CALENDAR_VIEW_FILTER_MIGRATION_VERSION = 1;

export interface CalendarViewFilterMigration {
  permanentlyHiddenCalendars: string[];
  viewHiddenIds: string[];
  migrationVersion: number;
  /** False when the migration flag is already set. Neither list is rewritten. */
  changed: boolean;
}

interface StoredCalendarViewFilter {
  hiddenCalendarIds: string[];
}

const EMPTY: StoredCalendarViewFilter = { hiddenCalendarIds: [] };

export function normalizeCalendarViewFilter(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const raw = (value as { hiddenCalendarIds?: unknown }).hiddenCalendarIds;
  if (!Array.isArray(raw)) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const id of raw) {
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export function readStoredCalendarViewFilter(): string[] {
  return normalizeCalendarViewFilter(loadDataSync<unknown>(CALENDAR_VIEW_FILTER_KEY, EMPTY));
}

function calendarIdList(value: readonly unknown[] | null | undefined): string[] {
  if (!value) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const id of value) {
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/**
 * Move every permanently hidden calendar into the view filter once.
 * A second call, or any call whose version is already current, leaves a
 * Settings hide where it is.
 */
export function migrateCalendarViewFilter(
  permanentlyHiddenCalendars: readonly unknown[] | null | undefined,
  viewHiddenIds: readonly string[],
  migrationVersion: number | undefined,
): CalendarViewFilterMigration {
  const permanent = calendarIdList(permanentlyHiddenCalendars);
  const viewHidden = calendarIdList(viewHiddenIds);
  const version = migrationVersion ?? 0;
  if (version >= CALENDAR_VIEW_FILTER_MIGRATION_VERSION) {
    return {
      permanentlyHiddenCalendars: permanent,
      viewHiddenIds: viewHidden,
      migrationVersion: version,
      changed: false,
    };
  }
  for (const id of permanent) {
    if (!viewHidden.includes(id)) viewHidden.push(id);
  }
  return {
    permanentlyHiddenCalendars: [],
    viewHiddenIds: viewHidden,
    migrationVersion: CALENDAR_VIEW_FILTER_MIGRATION_VERSION,
    changed: true,
  };
}

interface MigratableCalendarSettings {
  permanentlyHiddenCalendars: string[];
  calendarViewFilterMigration: number;
}

/**
 * Apply the one-time move to the settings copy that was just loaded.
 * `readLatest` re-reads the server so a migration computed from a stale
 * copy is not written over a document that already has the flag (and any
 * Settings hide saved with it). The cleared list and the flag are returned
 * for the normal settings save. The view-filter ids are written here, before
 * that save, so a reload sees both.
 */
export async function applyCalendarViewFilterMigration<T extends MigratableCalendarSettings>(
  settings: T,
  readLatest: () => Promise<T | null>,
): Promise<T> {
  if (settings.calendarViewFilterMigration >= CALENDAR_VIEW_FILTER_MIGRATION_VERSION) {
    return settings;
  }

  const latest = await readLatest();
  if (latest && latest.calendarViewFilterMigration >= CALENDAR_VIEW_FILTER_MIGRATION_VERSION) {
    return latest;
  }
  const base = latest ?? settings;
  if (base.calendarViewFilterMigration >= CALENDAR_VIEW_FILTER_MIGRATION_VERSION) return base;

  const migrated = migrateCalendarViewFilter(
    base.permanentlyHiddenCalendars,
    normalizeCalendarViewFilter(await loadData<unknown>(CALENDAR_VIEW_FILTER_KEY, EMPTY)),
    base.calendarViewFilterMigration,
  );
  if (!migrated.changed) return base;
  await saveData(CALENDAR_VIEW_FILTER_KEY, {
    hiddenCalendarIds: migrated.viewHiddenIds,
  } satisfies StoredCalendarViewFilter);
  return {
    ...base,
    permanentlyHiddenCalendars: migrated.permanentlyHiddenCalendars,
    calendarViewFilterMigration: migrated.migrationVersion,
  };
}

/** Ids whose events are left off the calendar view: Settings hides plus pill taps. */
export function hiddenCalendarIdsForView(
  viewHidden: ReadonlySet<string>,
  permanentlyHidden: readonly string[],
): Set<string> {
  const next = new Set<string>();
  for (const id of permanentlyHidden) {
    if (typeof id === 'string' && id.length > 0) next.add(id);
  }
  for (const id of viewHidden) next.add(id);
  return next;
}

export function toggleCalendarViewFilter(hiddenIds: readonly string[], calendarId: string): string[] {
  return hiddenIds.includes(calendarId)
    ? hiddenIds.filter((id) => id !== calendarId)
    : [...hiddenIds, calendarId];
}

export function useCalendarViewFilter(settingsLoaded = true) {
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => readStoredCalendarViewFilter());
  const hiddenIdsRef = useRef(hiddenIds);
  const touched = useRef(false);

  useEffect(() => {
    // Wait until settings have been read. The migration writes this filter
    // during that read; loading earlier can apply an empty copy over it.
    if (!settingsLoaded) return;
    let cancelled = false;
    loadData<unknown>(CALENDAR_VIEW_FILTER_KEY, EMPTY).then((data) => {
      if (cancelled || touched.current) return;
      const ids = normalizeCalendarViewFilter(data);
      hiddenIdsRef.current = ids;
      setHiddenIds(ids);
    });
    return () => {
      cancelled = true;
    };
  }, [settingsLoaded]);

  const hiddenCalendars = useMemo(() => new Set(hiddenIds), [hiddenIds]);

  const toggleCalendar = useCallback((calendarId: string) => {
    touched.current = true;
    const next = toggleCalendarViewFilter(hiddenIdsRef.current, calendarId);
    hiddenIdsRef.current = next;
    setHiddenIds(next);
    void saveData(CALENDAR_VIEW_FILTER_KEY, { hiddenCalendarIds: next } satisfies StoredCalendarViewFilter);
  }, []);

  return { hiddenCalendars, toggleCalendar };
}
