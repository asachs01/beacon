/**
 * Nightly Bombadil specification for standalone Beacon with no Home Assistant.
 *
 * Origin should be a production build served by `server.cjs` with HA_URL /
 * HA_TOKEN unset, paired via cookie, and seeded by
 * `scripts/bombadil-standalone-seed.mjs` (3+ family members with chores,
 * setup checklist dismissed, voice button on, one cached photo).
 *
 * Catches product bugs the demo build cannot: raw HA error text (#373),
 * Chores column clipping at tablet widths (#380), and floating buttons
 * covering other controls (#367, #377, #425). Screensaver / PIN-lock demo
 * contracts stay in `specification.ts`.
 */
import { always } from '@antithesishq/bombadil';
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
import { findFloatingOverlaps } from './floating-overlap.ts';
import {
  noRawErrorTextInUi,
  rootIsNeverBlank,
} from './specification.ts';

export {
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
  noRawErrorTextInUi,
  rootIsNeverBlank,
};

type ChoresOverflow = {
  present: boolean;
  clipped: boolean;
  scrollWidth: number;
  clientWidth: number;
};

/**
 * Third (and later) family columns must either fit or sit in a scroller that
 * actually extends. A grid with scrollWidth > clientWidth and no room for
 * the third column is the #380 failure mode at 800x531.
 */
const choresOverflow = extract((state): ChoresOverflow => {
  const grid = state.document.querySelector('.chores-family-grid');
  if (!(grid instanceof HTMLElement)) {
    return { present: false, clipped: false, scrollWidth: 0, clientWidth: 0 };
  }
  const scrollWidth = grid.scrollWidth;
  const clientWidth = grid.clientWidth;
  return {
    present: true,
    clipped: scrollWidth > clientWidth + 1,
    scrollWidth,
    clientWidth,
  };
});

/** Chores member columns fit the viewport (no silent horizontal clip). */
export const choresColumnsFit = always(() => {
  const hit = choresOverflow.current;
  if (!hit.present) return true;
  return !hit.clipped;
});

const floatingOverlaps = extract((state) => (
  findFloatingOverlaps(state.document, state.window)
));

/**
 * The floating voice, keyboard and Quick add buttons never cover another
 * control, a dialog, an assignee badge or the Photo Frame clock.
 */
export const floatingControlsStayClear = always(() => (
  floatingOverlaps.current.length === 0
));

function findNavButton(document: Document, name: string): HTMLElement | null {
  const buttons = [...document.querySelectorAll('button')];
  const match = buttons.find((el) => {
    if (!(el instanceof HTMLElement)) return false;
    const label = (el.getAttribute('aria-label') || '').trim();
    const title = (el.getAttribute('title') || '').trim();
    const text = (el.textContent || '').trim();
    return label === name || title === name || text === name;
  });
  return match instanceof HTMLElement ? match : null;
}

async function openNamedView(document: Document, name: string): Promise<void> {
  const direct = findNavButton(document, name);
  if (direct) {
    direct.click();
    return;
  }
  const more = findNavButton(document, 'More');
  more?.click();
  const nested = findNavButton(document, name);
  nested?.click();
}

const openChores = registerCustomAction('openChores', async (document) => {
  await openNamedView(document, 'Chores');
});

const openDashboard = registerCustomAction('openDashboard', async (document) => {
  await openNamedView(document, 'Dashboard');
});

const openPhotos = registerCustomAction('openPhotos', async (document) => {
  await openNamedView(document, 'Photos');
});

const openStandaloneKidDisplay = registerCustomAction('openStandaloneKidDisplay', async (_document, window) => {
  window.location.assign('/?display=maya');
});

const openStandaloneShell = registerCustomAction('openStandaloneShell', async (_document, window) => {
  window.location.assign('/');
});

/** Opens the sheet, then scrolls to Done, where the floats used to sit. */
const openMakeItMine = registerCustomAction('openMakeItMine', async (document) => {
  document.querySelector<HTMLElement>('.focus-mine')?.click();
  await new Promise<void>((resolve) => { setTimeout(resolve, 100); });
  const sheet = document.querySelector('.focus-sheet');
  if (sheet) sheet.scrollTop = sheet.scrollHeight;
});

const openWeather = registerCustomAction('openWeather', async (document) => {
  await openNamedView(document, 'Weather');
});

const submitShoppingCommand = registerCustomAction(
  'submitShoppingCommand',
  async (document, window) => {
    const typeBtn =
      document.querySelector<HTMLElement>('.voice-assist-type')
      || [...document.querySelectorAll('button')].find((el) => (
        el.getAttribute('aria-label') === 'Type a command'
        || el.getAttribute('title') === 'Type a command'
      ));
    if (typeBtn instanceof HTMLElement) typeBtn.click();

    const input = document.querySelector<HTMLInputElement>('.voice-assist-input');
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(input, 'add milk to the shopping list');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));

    const form = input.closest('form');
    if (form) {
      form.requestSubmit();
      return;
    }
    const send = document.querySelector<HTMLElement>('.voice-assist-send');
    send?.click();
  },
);

const onKidDisplay = extract((state) => (
  state.document.querySelector('.focus-view') !== null
));

const targetSurfaceActions = actions(() => (
  onKidDisplay.current
    ? [openMakeItMine(), openStandaloneShell()]
    : [
      openChores(),
      openDashboard(),
      openPhotos(),
      openWeather(),
      openStandaloneKidDisplay(),
      submitShoppingCommand(),
    ]
));

/**
 * Prefer the surfaces that exercise #373 / #380 / #367 / #377 / #425, then
 * light exploration.
 * No idle/screensaver nudges: standalone has a multi-minute product idle.
 */
export const standaloneScenarioActions = weighted([
  [8, targetSurfaceActions],
  [2, waitOnce],
]);

export const defaultExploration = weighted([
  [3, clicks],
  [1, inputs],
  [1, scroll],
  [1, hovers],
  [1, reload],
]);
