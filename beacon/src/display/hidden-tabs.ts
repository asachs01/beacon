/**
 * Sidebar tabs a parent can hide under Settings → Appearance, in sidebar
 * order. Settings is not listed: it always stays, so nothing can be hidden
 * for good. The sidebar's own view type is built from this list.
 */
export const HIDEABLE_TABS = [
  'dashboard',
  'calendar',
  'chores',
  'grocery',
  'meals',
  'tasks',
  'leaderboard',
  'music',
  'photos',
  'timer',
  'weather',
] as const;

export type HideableTab = (typeof HIDEABLE_TABS)[number];

/** Every sidebar view: the hideable tabs plus Settings. */
type NavView = HideableTab | 'settings';

/** Slots in the phone's bottom tab bar, before the More button. */
export const MOBILE_TAB_SLOTS = 4;

/** Tabs that get the bottom-bar slots first, when they are shown. */
const MOBILE_TAB_PREFERENCE: readonly NavView[] = ['dashboard', 'calendar', 'chores', 'music'];

/**
 * Known ids only, each once, in sidebar order. At least one tab stays
 * visible: a list that would hide every tab keeps the dashboard.
 */
export function normalizeHiddenTabs(value: unknown): HideableTab[] {
  if (!Array.isArray(value)) return [];
  const wanted = new Set(value.filter((id): id is string => typeof id === 'string'));
  const hidden = HIDEABLE_TABS.filter((id) => wanted.has(id));
  if (hidden.length === HIDEABLE_TABS.length) return hidden.filter((id) => id !== 'dashboard');
  return hidden;
}

/** Settings is never hidden. */
export function isTabHidden(hidden: readonly string[], view: NavView): boolean {
  return view !== 'settings' && hidden.includes(view);
}

/**
 * The view to open when `preferred` is hidden: the preferred view if it is
 * shown, then the dashboard, then the first shown tab.
 */
export function firstVisibleView(hidden: readonly string[], preferred: NavView): NavView {
  if (!isTabHidden(hidden, preferred)) return preferred;
  if (!isTabHidden(hidden, 'dashboard')) return 'dashboard';
  return HIDEABLE_TABS.find((id) => !isTabHidden(hidden, id)) ?? 'settings';
}

/**
 * Split the shown tabs between the phone's bottom bar and its More menu.
 * The usual four keep their slots while shown; a hidden one's slot goes to
 * the next shown tab in sidebar order. Both lists keep sidebar order.
 */
export function splitMobileTabs<T extends NavView>(
  visible: readonly T[],
  slots: number = MOBILE_TAB_SLOTS,
): { bar: T[]; more: T[] } {
  const preferred = visible.filter((id) => MOBILE_TAB_PREFERENCE.includes(id));
  const others = visible.filter((id) => !MOBILE_TAB_PREFERENCE.includes(id));
  const chosen = new Set<T>([...preferred, ...others].slice(0, slots));
  return {
    bar: visible.filter((id) => chosen.has(id)),
    more: visible.filter((id) => !chosen.has(id)),
  };
}
