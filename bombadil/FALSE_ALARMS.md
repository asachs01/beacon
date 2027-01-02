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
