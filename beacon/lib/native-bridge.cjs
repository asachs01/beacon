'use strict';

/**
 * Native shell / server UI handshake.
 *
 * The Capacitor app can show the UI this Beacon process serves instead of
 * the copy bundled in the APK. `bridge` is that contract, not the app semver.
 *
 * Bump NATIVE_BRIDGE_VERSION when a remote page needs a shell behavior the
 * previous shell does not have: how the device session is attached, which
 * Capacitor plugins the page calls, or the Kid Display `?display=` value the
 * shell preserves across launches. The shell accepts only an inclusive range
 * it was built with (`NATIVE_BRIDGE_MIN` / `NATIVE_BRIDGE_MAX` in
 * src/native/remote-ui.ts). A server outside that range stays on the bundled UI.
 *
 * Version 1: the page is the normal Beacon SPA. When the shell's
 * REMOTE_UI_ENABLED constant is on, it loads the paired origin only,
 * attaches the device session the same way bundled add-on mode does, and
 * preserves `?display=` for Kid Display. The constant is currently false:
 * the shell stays on the built-in UI. This endpoint is unchanged.
 *
 * This response is public. It must not include tokens, URLs, or family data.
 */

const NATIVE_BRIDGE_VERSION = 1;

function nativeBridgeDocument() {
  return { bridge: NATIVE_BRIDGE_VERSION };
}

module.exports = {
  NATIVE_BRIDGE_VERSION,
  nativeBridgeDocument,
};
