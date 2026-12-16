/**
 * Marker the Android shell leaves on every page it loads.
 *
 * Capacitor.getPlatform() is `android` only when `window.androidBridge` is
 * present. Capacitor 8 registers that object with
 * WebViewCompat.addWebMessageListener for the origins in capacitor.config
 * (`https://localhost` only: `server.url` and `allowNavigation` are unset).
 * A paired server origin is not in that list, so on a WebView that supports
 * WEB_MESSAGE_LISTENER the remote page has no `androidBridge` and
 * @capacitor/core reports `web`.
 *
 * Older WebViews fall back to addJavascriptInterface, which is visible on
 * every origin, and getPlatform() returns `android` there.
 *
 * `android.appendUserAgent` is a WebView setting, so navigator.userAgent
 * carries the token on the remote page even when the bridge script never
 * runs. The injected script also sets `window.__beaconAndroidShell` at
 * document start, or as the first script in `<head>` on older WebViews,
 * before the deferred app module evaluates.
 */
export const ANDROID_SHELL_UA_TOKEN = 'BeaconAndroidShell';

/** `window` flag set by RemoteShellPolicy before the Capacitor bridge script. */
export const ANDROID_SHELL_FLAG = '__beaconAndroidShell';

export interface AndroidShellScope {
  userAgent?: string;
  beaconAndroidShell?: boolean;
}

/** True when this page is inside the Android Capacitor shell. */
export function androidShellMarkerPresent(scope?: AndroidShellScope): boolean {
  if (scope) {
    if (scope.beaconAndroidShell) return true;
    return typeof scope.userAgent === 'string' && scope.userAgent.includes(ANDROID_SHELL_UA_TOKEN);
  }
  if (typeof navigator !== 'undefined' && navigator.userAgent.includes(ANDROID_SHELL_UA_TOKEN)) {
    return true;
  }
  if (typeof window !== 'undefined') {
    const flag = (window as unknown as Record<string, unknown>)[ANDROID_SHELL_FLAG];
    if (flag) return true;
  }
  return false;
}
