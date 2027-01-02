/**
 * Nightly Bombadil specification for the Beacon demo build.
 *
 * Origin should be the demo preview with `?bombadil=1` so installDemo seeds a
 * family PIN lock (hasPin only), short screensaver idle, edit-dashboard PIN,
 * and kiosk mode. See bombadil/FALSE_ALARMS.md for tuned-out defaults and
 * known driver gaps (no touch / drag / native).
 *
 * Defaults `noHttpErrorCodes` and `noConsoleErrors` are intentionally not
 * re-exported: demo HA connection noise is expected. Uncaught exceptions and
 * unhandled rejections stay exported.
 */
import { always, eventually } from '@antithesishq/bombadil';
import {
  actions,
  extract,
  registerCustomAction,
  weighted,
} from '@antithesishq/bombadil/browser';
import {
  clicks,
  hovers,
  inputs,
  reload,
  scroll,
  waitOnce,
} from '@antithesishq/bombadil/browser/defaults/actions';
import {
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from '@antithesishq/bombadil/browser/defaults/properties';
import rawErrorPatterns from './raw-error-patterns.json' with { type: 'json' };

export { noUncaughtExceptions, noUnhandledPromiseRejections };

/**
 * Short no-input nudge. Bombadil aborts custom actions around ~5s, so we stay
 * under that and let many nudges accumulate toward the short idle seed.
 */
const IDLE_NUDGE_MS = 4_000;

async function sleepWallClock(ms: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    await new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => resolve();
      channel.port2.postMessage(null);
    });
  }
}

const rawPatterns: string[] = Array.isArray(rawErrorPatterns)
  ? rawErrorPatterns.map(String)
  : [];

function visibleBodyText(document: Document): string {
  const root = document.body;
  if (!root) return '';
  const clone = root.cloneNode(true) as HTMLElement;
  for (const node of clone.querySelectorAll('script, style, noscript')) {
    node.remove();
  }
  return clone.innerText || clone.textContent || '';
}

const pageText = extract((state) => visibleBodyText(state.document));

/**
 * No raw error / debug strings in visible UI chrome.
 * Pattern list: bombadil/raw-error-patterns.json (single source of truth).
 */
export const noRawErrorTextInUi = always(() => {
  const text = pageText.current;
  return rawPatterns.every((pattern) => !text.includes(pattern));
});

const rootMount = extract((state) => {
  const root = state.document.querySelector('#root');
  if (!root) return { exists: false, blank: true };
  const hasChild = root.childElementCount > 0;
  const hasText = (root.textContent || '').trim().length > 0;
  return { exists: true, blank: !hasChild && !hasText };
});

/** React mount point `#root` is present and never stays empty. */
export const rootIsNeverBlank = always(() => (
  rootMount.current.exists && !rootMount.current.blank
));

const setupChecklistCount = extract(
  (state) => state.document.querySelectorAll('.setup-checklist-overlay').length,
);

/** At most one setup checklist overlay (demo suppresses it; still guard duplicates). */
export const atMostOneSetupChecklistOverlay = always(() => (
  setupChecklistCount.current <= 1
));

function parseTimerDisplay(text: string): { ok: boolean } {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return { ok: true };
  if (/nan/i.test(trimmed)) return { ok: false };
  // Displayed countdowns look like 05:00, 1:02:03, or 0:00 - never signed.
  if (/-/.test(trimmed)) return { ok: false };
  return { ok: true };
}

const timerDisplays = extract((state) => {
  const nodes = state.document.querySelectorAll(
    '.timer-display, .timer-card-time, .timer-chip-time',
  );
  const values: string[] = [];
  for (const node of nodes) {
    const text = (node.textContent || '').trim();
    if (text) values.push(text);
  }
  return values;
});

/** Visible timer readouts are never negative or NaN. */
export const timersNeverNegativeOrNaN = always(() => (
  timerDisplays.current.every((text) => parseTimerDisplay(text).ok)
));

const sidebarActive = extract((state) => {
  const icons = [...state.document.querySelectorAll('.sidebar-icon')].filter((el) => {
    if (!(el instanceof HTMLElement)) return false;
    const style = state.window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  if (icons.length === 0) {
    return { sidebarVisible: false, active: 0 };
  }
  const active = icons.filter((el) => el.classList.contains('sidebar-icon--active')).length;
  return { sidebarVisible: true, active };
});

/**
 * When the sidebar is on screen, exactly one nav icon is active.
 * Kiosk-hidden sidebars (no visible icons) are exempt.
 */
export const exactlyOneActiveSidebarIcon = always(() => {
  const snap = sidebarActive.current;
  if (!snap.sidebarVisible) return true;
  return snap.active === 1;
});

const nightDimBlocking = extract((state) => {
  const dim = state.document.querySelector('.night-dim, [data-testid="night-dim"]');
  if (!(dim instanceof HTMLElement)) {
    return { present: false, blocksPointer: false };
  }
  const pe = state.window.getComputedStyle(dim).pointerEvents;
  return { present: true, blocksPointer: pe !== 'none' };
});

/**
 * Night dim never intercepts taps (including after wake). The overlay must
 * keep `pointer-events: none` whenever it is mounted.
 */
export const nightDimNeverBlocksNavigation = always(() => (
  !nightDimBlocking.current.blocksPointer
));

type OverflowHit = {
  scrollWidth: number;
  viewportWidth: number;
  overflowingSelectors: string[];
};

const overflow = extract((state): OverflowHit => {
  const { document, window } = state;
  const viewportWidth = window.innerWidth;
  const scrollWidth = Math.max(
    document.documentElement?.scrollWidth ?? 0,
    document.body?.scrollWidth ?? 0,
  );
  const overflowingSelectors: string[] = [];
  const candidates = document.querySelectorAll(
    'a, button, input, select, textarea, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"])',
  );
  const viewportHeight = window.innerHeight;
  const inHorizontalScroller = (el: Element): boolean => {
    let node: Element | null = el.parentElement;
    while (node && node !== document.documentElement) {
      const overflowX = window.getComputedStyle(node).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'overlay') {
        return true;
      }
      node = node.parentElement;
    }
    return false;
  };
  for (const el of candidates) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.closest('[aria-hidden="true"], [hidden]')) continue;
    if (inHorizontalScroller(el)) continue;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    // Off-canvas drawers (translated fully outside) are not visible overflow.
    const intersects =
      rect.left < viewportWidth
      && rect.right > 0
      && rect.top < viewportHeight
      && rect.bottom > 0;
    if (!intersects) continue;
    if (rect.right > viewportWidth + 1 || rect.left < -1) {
      const label =
        el.id
          ? `#${el.id}`
          : el.className
            ? `${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/).slice(0, 2).join('.')}`
            : el.tagName.toLowerCase();
      overflowingSelectors.push(label);
      if (overflowingSelectors.length >= 8) break;
    }
  }
  return { scrollWidth, viewportWidth, overflowingSelectors };
});

/**
 * Nothing overflows horizontally: document scrollWidth stays within the
 * viewport, and visible interactive controls stay on-screen.
 */
export const noHorizontalOverflow = always(() => {
  const hit = overflow.current;
  if (hit.scrollWidth > hit.viewportWidth + 1) return false;
  return hit.overflowingSelectors.length === 0;
});

type PinLockSnapshot = {
  parentMenu: boolean;
  focusSettings: boolean;
  editChrome: boolean;
  pinDialog: boolean;
};

const pinLock = extract((state): PinLockSnapshot => {
  const doc = state.document;
  return {
    parentMenu: !!doc.querySelector('.focus-parent-dialog, #focus-parent-title'),
    focusSettings: !!doc.querySelector('.focus-settings-overlay'),
    editChrome: !!doc.querySelector('.dash-card-add-float'),
    pinDialog: !!doc.querySelector(
      '.kiosk-reveal-dialog #kiosk-reveal-pin, .kiosk-reveal-dialog #dashboard-edit-pin',
    ),
  };
});

/**
 * PIN-locked surfaces never show protected content without a correct PIN.
 *
 * The `?bombadil=1` demo seed sets `hasPin` without storing digits, and the
 * preview has no `/beacon-auth/verify-pin`, so unlocks fail closed. Parent
 * menu, Kid Display settings, and dashboard edit chrome must stay hidden.
 */
export const pinLockHidesProtectedContent = always(() => {
  const snap = pinLock.current;
  return !snap.parentMenu && !snap.focusSettings && !snap.editChrome;
});

const screensaverVisible = extract(
  (state) => !!state.document.querySelector('[data-testid="screensaver-overlay"]'),
);

/**
 * After the configured idle time with no input, the screensaver is showing.
 * Regression guard for the kiosk idle stall in #432. Idle nudges (below) are
 * weighted so the short demo idle seed can elapse without pointer activity.
 */
export const screensaverReturnsAfterIdle = eventually(
  () => screensaverVisible.current,
).within(3, 'minutes');

const onKidDisplay = extract((state) => {
  try {
    return new URL(state.window.location.href).searchParams.has('display');
  } catch {
    return false;
  }
});

const nudgeIdle = registerCustomAction('nudgeIdle', async () => {
  await sleepWallClock(IDLE_NUDGE_MS);
});

const openKidDisplay = registerCustomAction('openKidDisplay', async (_document, window) => {
  const url = new URL(window.location.href);
  url.searchParams.set('bombadil', '1');
  url.searchParams.set('display', 'sam-rivera');
  window.location.assign(url.toString());
});

const openFamilyShell = registerCustomAction('openFamilyShell', async (_document, window) => {
  const url = new URL(window.location.href);
  url.searchParams.set('bombadil', '1');
  url.searchParams.delete('display');
  window.location.assign(url.toString());
});

const idleNudgeActions = actions(() => (
  screensaverVisible.current ? [] : [nudgeIdle()]
));

const shellNavigationActions = actions(() => {
  // location.assign resets idle - only explore routes after screensaver shows.
  if (!screensaverVisible.current) return [];
  return onKidDisplay.current ? [openFamilyShell()] : [openKidDisplay()];
});

/**
 * Prefer accumulating idle time so screensaverReturnsAfterIdle can fire.
 * No navigation until the screensaver has shown once.
 */
export const beaconScenarioActions = weighted([
  [50, idleNudgeActions],
  [5, waitOnce],
  [2, shellNavigationActions],
]);

/**
 * Explore the UI after the screensaver has proven it can appear. Pointer
 * activity before that prevents the idle contract from ever holding.
 * Viewport resizing stays out - the CI matrix owns width/height.
 */
export const defaultExploration = weighted([
  [3, clicks],
  [1, inputs],
  [1, scroll],
  [1, hovers],
  [1, reload],
]).when(() => screensaverVisible.current);