# Bombadil false alarms

Tuned-out or known-noisy checks for the nightly Bombadil job against the demo build (`vite build --mode demo` + `vite preview`, origin `/?bombadil=1`).

Update this file when a property is weakened, skipped, or filtered, and say why. Do not delete a property just to silence a run — record the reason here.

## Intentionally not exported from defaults

| Default property | Why it stays out |
| --- | --- |
| `noHttpErrorCodes` | The static demo preview has no Home Assistant / Beacon API. Navigation timing and asset probes can surface 4xx/5xx without a product bug. |
| `noConsoleErrors` | Demo mode logs expected connection / sensor noise that is not a UI contract failure. Uncaught exceptions and unhandled rejections still run via the defaults we do export. |

## Filters inside custom properties

| Property | Filter | Why |
| --- | --- | --- |
| `noRawErrorTextInUi` | Ignore matches inside `<script>` / `<style>` text and the Bombadil seed marker attributes | Source and tooling strings are not user-visible chrome. |
| `noHorizontalOverflow` | Ignore `aria-hidden` / `[hidden]` ancestors, zero-size rects, opacity 0, elements that do not intersect the viewport, and controls inside `overflow-x: auto|scroll` ancestors | Off-canvas drawers and intentional horizontal chip/scroller rows (e.g. member headers mid-scroll) are not document overflow bugs. Document `scrollWidth <= viewport` still applies. |

## Screensaver timing

`screensaverReturnsAfterIdle` is an `eventually(...).within(3, "minutes")` check. The `?bombadil=1` demo seed sets a **3 second** idle (`BOMBADIL_SCREENSAVER_IDLE_MINUTES = 3/60`): a product-like 1-minute idle never accumulates under Bombadil because CDP state capture keeps waking `ScreenSaver`'s input listeners. `ScreenSaver` also uses a 1s poll in that demo mode. Custom actions that block for a full minute are aborted by Bombadil (~5s) and trip its quiescence timer; the spec uses short `nudgeIdle` gaps (~4s) instead.
