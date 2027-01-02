# Bombadil false alarms

Tuned-out or known-noisy checks for the nightly Bombadil jobs:

- **Demo:** `vite build --mode demo` + `vite preview` serving `dist/`, origin `/?bombadil=1` (`bombadil/specification.ts`).
- **Standalone (no Home Assistant):** `npm run build` + `node server.cjs` with `HA_URL` / `HA_TOKEN` / `SUPERVISOR_TOKEN` unset, paired cookie, seed from `scripts/bombadil-standalone-seed.mjs`, origin `/` (`bombadil/standalone.ts`).

Update this file when a property is weakened, skipped, or filtered, and say why. Do not delete a property just to silence a run - record the reason here.

## Action pin

CI uses `antithesishq/bombadil-action@v3` (commit SHA) with `version: 0.9.0`, and pins `actions/checkout`, `actions/setup-node`, and `actions/upload-artifact` by commit SHA too. The current action README documents `@v3` for Bombadil 0.7+; `@v2` is the older 0.6.x line and is not what this repo targets. A property violation exits with code `2`.

## Intentionally not exported from defaults

| Default property | Why it stays out |
| --- | --- |
| `noHttpErrorCodes` | Demo / preview has expected HA connection failures (no live Core). Exporting this default fires on that noise; do **not** weaken `noUncaughtExceptions` to compensate - leave HTTP checks out instead. |
| `noConsoleErrors` | Same HA / sensor connection noise logs at `console.error` without a UI contract break. Uncaught exceptions and unhandled rejections remain exported. |

## Filters inside custom properties

| Property | Filter | Why |
| --- | --- | --- |
| `noRawErrorTextInUi` | Ignore matches inside `<script>` / `<style>` text and the Bombadil seed marker attributes | Source and tooling strings are not user-visible chrome. |
| `noHorizontalOverflow` | Ignore `aria-hidden` / `[hidden]` ancestors, zero-size rects, opacity 0, elements that do not intersect the viewport, and controls inside `overflow-x: auto|scroll` ancestors | Off-canvas drawers and intentional horizontal chip/scroller rows (e.g. member headers mid-scroll) are not document overflow bugs. Document `scrollWidth <= viewport` still applies. |
| `choresColumnsFit` (standalone only) | Only evaluates when `.chores-family-grid` is mounted | The demo `noHorizontalOverflow` filter skips controls inside `overflow-x: auto` ancestors, so the Chores third-column clip (#380) needs this dedicated grid `scrollWidth > clientWidth` check. |
| `floatingControlsStayClear` (standalone only) | Ignore floats and controls that are `aria-hidden` / `[hidden]` / `[inert]`, `visibility: hidden`, `display: none`, opacity 0 (self or ancestor), zero-size, or offscreen | Nothing is painted there, so nothing is covered. The Make it mine sheet hides the voice buttons with `visibility: hidden` while it is open. |
| `floatingControlsStayClear` | Ignore a float whose centre is covered by a `position: fixed` layer that fills the viewport | Modals and the photo screensaver stack above the floats, so the floats cannot cover them. |
| `floatingControlsStayClear` | Clip each control to its `overflow` ancestors, and ignore one that a vertical scroller can still raise clear of the float | A row passing under a button mid-scroll is normal. The bug is a control that stays covered at the end of the scroll. |
| `floatingControlsStayClear` | Ignore controls in the same cluster as the float | The quick add menu and the voice card belong to the button. |
| `floatingControlsStayClear` | Ignore `.month-day` cells | The month grid fills the view and each cell is larger than a button, so the rest of the cell stays tappable. |
| `floatingControlsStayClear` | Ignore overlaps of 3px or less on either axis | Subpixel rounding and the hover scale on the round buttons. |
| `controlsAreNotClipped` (standalone only) | Skip `.sidebar-icon--active` | The active tab's indicator bar is a `::before` drawn 8px outside the button, which raises `scrollWidth`. The label itself fits. Inactive sidebar icons are still checked. |
| `controlsAreNotClipped` | Ignore a `<select>` with a non-empty value, and typed text in an `<input>` | Those hold user data (entity, calendar and list names, tokens) of any length, and the field truncates or scrolls it on purpose. Placeholders and empty-value options such as "All domains" are Beacon's own copy and must fit. |
| `controlsAreNotClipped` | Ignore `aria-hidden` / `[hidden]` ancestors, `visibility: hidden`, opacity 0, and zero-size or inline boxes | Nothing visible to clip; inline boxes have no `clientWidth`. |
| `controlsAreNotClipped` | The squeezed-description check needs text that wraps within a text node, in a `.settings-row-sublabel` under 150px wide | Status lines stacked on purpose (`.settings-status-lines`) are narrow but not wrapped. |
| `textMeetsContrastMinimum` (standalone only) | See [Text contrast filters](#text-contrast-filters) | Checks a list of interface text, not every node. |

`controlsAreNotClipped` does not exempt the `.settings-btn` ellipsis. It is a last resort for text wider than a whole row, and a button reading "Dow..." is the #423 bug.

## Text contrast filters

`textMeetsContrastMinimum` (`bombadil/standalone.ts`, logic in `bombadil/contrast.ts`) fails when listed text is under WCAG AA: 4.5:1, or 3:1 for large text (24px, or 18.66px bold). It blends translucent backgrounds up to the first opaque ancestor. Over the dashboard picture it blends the picture at its strength with a black and then a white pixel, so the result does not depend on the photo.

Nodes it skips:

| Skipped | Why |
| --- | --- |
| `aria-hidden`, `[hidden]`, `[inert]`, `display: none`, `visibility: hidden`, rects of 1px or less, off-viewport | Nobody can see the text. |
| Fully transparent text, or any ancestor with opacity under 1 | Transparent text is not drawn. Faded rows (completed tasks, past events) are dimmed on purpose. |
| Disabled controls | WCAG 1.4.3 exempts them. |
| Running animations and transitions | In-between colors are not a resting state. |
| Text with no letter or number | Emoji, arrows and dots are glyphs, not text. |
| An ancestor with a CSS `background-image`, or a color the parser does not know | The background cannot be computed. |

Real low contrast the selector list leaves out. These are gaps, not false alarms. Add the selector when one is fixed:

| Left out | Why |
| --- | --- |
| Active nav label, today's weekday, active buttons, primary buttons | They use the theme accent. Several accents (Skylight blue, Nord, Dracula, Rose, Forest) are under 4.5:1. |
| Member names away from the picture | The family picks those colors. |
| Event card text | It sits on a calendar's own color. |
| Screens other than the Dashboard while a picture is set | Only the Dashboard has a scrim (#378). Chores, Calendar and Meals text can still be hard to read over a strong picture. |
| Photo frame hint, Kid Display | Not part of #426, #427 or #378. |

It is not in the demo spec: that job runs in kiosk mode with the nav hidden, always in Beacon Dark, and stops at the first violation.

## Screensaver timing

`screensaverReturnsAfterIdle` is an `eventually(...).within(3, "minutes")` check. The `?bombadil=1` demo seed sets a **3 second** idle (`BOMBADIL_SCREENSAVER_IDLE_MINUTES = 3/60`): a product-like 1-minute idle never accumulates under Bombadil because CDP state capture keeps waking `ScreenSaver`'s input listeners. `ScreenSaver` also uses a 1s poll in that demo mode. Custom actions that block for a full minute are aborted by Bombadil (~5s) and trip its quiescence timer; the spec uses short `nudgeIdle` gaps (~4s) instead.

## Known driver gaps

Bombadil’s browser driver (as used here) does **not**:

| Gap | Impact on Beacon |
| --- | --- |
| Touch / multi-touch actions | The #432-style kiosk bug (touch triple-tap corner gesture leaving idle timers stalled) may **not** reproduce. Mouse clicks are not a substitute. |
| Drag / pointer-drag generators aimed at GridStack or `@dnd-kit` | Dashboard edit layout dragging is largely unexplored. |
| Native (iOS / Android / Capacitor) drivers | Nightly Bombadil covers the web demo and standalone web server only; Capacitor shells are out of scope. |

## Standalone vs demo

The demo job cannot see raw `HA_URL is not set` / `HA API 503` UI (#373) or a real three-column Chores board without HA. The standalone job skips screensaver / PIN-lock demo contracts (multi-minute product idle; no `?bombadil=1` seed). Each job keeps its own open tracker issue (distinct HTML markers), updated in place.

The demo job also has the voice buttons off, so `floatingControlsStayClear` (#367, #377, #425) runs in the standalone job. Its geometry lives in `bombadil/floating-overlap.ts`, which the vitest suite `src/components/floating-controls-layout.test.tsx` runs too. The seed writes one cached album photo (`--data-dir`) because Photo Frame has no clock without a photo.

Document new gaps here when a property cannot be exercised for driver reasons.
