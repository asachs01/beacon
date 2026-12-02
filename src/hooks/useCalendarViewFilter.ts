import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadData, loadDataSync, saveData } from '../api/beacon-store';

/**
 * View-level calendar filter, stored the same way as the dashboard's saved
 * views: local cache plus the add-on data API. A pill tap writes here.
 * Settings → Calendar uses `permanentlyHiddenCalendars` and is a different
 * choice; this hook never reads or writes that list. Existing installs that
 * already have ids in `permanentlyHiddenCalendars` are left as they are,
 * because a tap and a Settings toggle were saved in the same array.
 */
export const CALENDAR_VIEW_FILTER_KEY = 'beacon-calendar-view-filter';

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

export function useCalendarViewFilter() {
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => readStoredCalendarViewFilter());
  const hiddenIdsRef = useRef(hiddenIds);
  const touched = useRef(false);

  useEffect(() => {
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
  }, []);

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
