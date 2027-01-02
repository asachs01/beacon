/**
 * Nightly Bombadil specification for standalone Beacon with no Home Assistant.
 *
 * Origin should be a production build served by `server.cjs` with HA_URL /
 * HA_TOKEN unset, paired via cookie, and seeded by
 * `scripts/bombadil-standalone-seed.mjs` (3+ family members with chores,
 * setup checklist dismissed, voice button on, one cached photo).
 *
 * Catches product bugs the demo build cannot: raw HA error text (#373),
 * Chores column clipping at tablet widths (#380), floating buttons covering
 * other controls (#367, #377, #425), clipped Settings controls (#368, #369,
 * #374, #423), and low-contrast text in Beacon Dark, Beacon Light, and over
 * a dashboard picture (#426, #427, #378).
 * Screensaver / PIN-lock demo contracts stay in `specification.ts`.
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
import { findClippedControls } from './clipped-controls.ts';
import { findFloatingOverlaps } from './floating-overlap.ts';
import {
  noRawErrorTextInUi,
  rootIsNeverBlank,
} from './specification.ts';
import { CHROME_TEXT, DASHBOARD_PICTURE_TEXT, findLowContrastText } from './contrast.ts';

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

const clippedControls = extract((state) => findClippedControls(state.document, state.window));

/** Buttons, labels, placeholders and Settings descriptions show their full text. */
export const controlsAreNotClipped = always(() => clippedControls.current.length === 0);

/**
 * Under a dashboard picture only the dashboard and the nav (which has its own
 * surface) are checked. See bombadil/FALSE_ALARMS.md for what is left out.
 */
const lowContrastText = extract((state) => {
  const hasPicture = state.document.querySelector('.beacon--with-background') !== null;
  return findLowContrastText(
    state.document,
    state.window,
    hasPicture ? DASHBOARD_PICTURE_TEXT : CHROME_TEXT,
  );
});

/** Interface text meets WCAG AA (4.5:1, or 3:1 when large) on its background. */
export const textMeetsContrastMinimum = always(() => lowContrastText.current.length === 0);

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

const openSettings = registerCustomAction('openSettings', async (document) => {
  await openNamedView(document, 'Settings');
});

const openSettingsSection = registerCustomAction(
  'openSettingsSection',
  async (document, _window, index: number) => {
    document.querySelectorAll<HTMLElement>('.settings-nav-item')[index]?.click();
  },
);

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

const openCalendar = registerCustomAction('openCalendar', async (document) => {
  await openNamedView(document, 'Calendar');
});

const openMeals = registerCustomAction('openMeals', async (document) => {
  await openNamedView(document, 'Meals');
});

const openTimer = registerCustomAction('openTimer', async (document) => {
  await openNamedView(document, 'Timer');
});

/** 1x1 PNG. The contrast check assumes the worst pixel, so the picture itself does not matter. */
const PICTURE_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mP4DwABAQEAHLCMmQAAAABJRU5ErkJggg==';
const PICTURE_STRENGTH = 90;

/**
 * Save a theme, with or without a strong dashboard picture, and reload into it.
 * Also clears completions: finished chores fade, and faded text is not checked,
 * so the fuzzer would otherwise hide the rewards within seconds.
 */
async function applyLook(window: Window, themeId: string, withPicture: boolean): Promise<void> {
  const headers = { 'Content-Type': 'application/json' };
  let backgroundImage = '';
  if (withPicture) {
    const upload = await window.fetch('/beacon-data/background-image', {
      method: 'POST',
      headers,
      body: JSON.stringify({ contentType: 'image/png', data: PICTURE_PNG, slot: 'landscape' }),
    });
    backgroundImage = (await upload.json()).id;
  }
  const current = await (await window.fetch('/beacon-data/beacon-settings')).json();
  await window.fetch('/beacon-data/beacon-settings', {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      ...current,
      themeId,
      backgroundImage,
      backgroundImageStrength: PICTURE_STRENGTH,
    }),
  });
  await window.fetch('/beacon-data/beacon_completions', { method: 'PUT', headers, body: '[]' });
  window.location.reload();
}

const showBeaconDark = registerCustomAction('showBeaconDark', async (_document, window) => {
  await applyLook(window, 'midnight', false);
});

const showBeaconLight = registerCustomAction('showBeaconLight', async (_document, window) => {
  await applyLook(window, 'midnight-light', false);
});

const showBeaconDarkPicture = registerCustomAction('showBeaconDarkPicture', async (_document, window) => {
  await applyLook(window, 'midnight', true);
});

const showBeaconLightPicture = registerCustomAction('showBeaconLightPicture', async (_document, window) => {
  await applyLook(window, 'midnight-light', true);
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

const settingsSectionCount = extract(
  (state) => state.document.querySelectorAll('.settings-nav-item').length,
);

/**
 * Jump straight to any Settings section. Other actions leave Settings, which
 * resets it to General, so random clicks rarely reach the later sections.
 */
const settingsSectionActions = actions(() => (
  settingsSectionCount.current === 0
    ? [openSettings()]
    : Array.from({ length: settingsSectionCount.current }, (_, index) => openSettingsSection(index))
));

const contrastViewActions = actions(() => [
  openDashboard(),
  openCalendar(),
  openMeals(),
  openTimer(),
]);

const lookActions = actions(() => [
  showBeaconDark(),
  showBeaconLight(),
  showBeaconDarkPicture(),
  showBeaconLightPicture(),
]);

/**
 * Prefer the surfaces that exercise #373 / #380 / #367 / #377 / #425, the
 * Settings sections and the contrast check, then light exploration.
 * No idle/screensaver nudges: standalone has a multi-minute product idle.
 */
export const standaloneScenarioActions = weighted([
  [8, targetSurfaceActions],
  [8, settingsSectionActions],
  [6, contrastViewActions],
  [2, lookActions],
  [2, waitOnce],
]);

export const defaultExploration = weighted([
  [3, clicks],
  [1, inputs],
  [1, scroll],
  [1, hovers],
  [1, reload],
]);
