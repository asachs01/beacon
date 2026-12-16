package com.sachshaus.beacon;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.WebView;

/**
 * Sends a WebView that is already showing the paired Beacon origin back to
 * the bundled UI, and stores the remote-UI preference as {@code off}.
 *
 * <p>1.67 navigated to the paired page and left {@code beacon_remote_ui} on.
 * That page has no {@code androidBridge} on a current Android WebView, so its
 * JavaScript cannot call {@code RemoteShell.loadBundled}. This runs from the
 * plugin's {@code load()} (cold start) and {@code handleOnResume()}, and again
 * from {@link BeaconWebViewClient#onPageFinished} in case the WebView restores
 * the paired URL after the first check. No tap is required.
 */
public final class RemoteShellRecovery {

    private RemoteShellRecovery() {}

    public static void apply(Context context, WebView webView, String bundledUrl) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(
            RemoteShellPolicy.CAPACITOR_PREFERENCES,
            Context.MODE_PRIVATE
        );
        String forced = RemoteShellPolicy.storedRemoteUiPreference(RemoteShellPolicy.REMOTE_UI_ENABLED);
        if (forced != null && !forced.equals(prefs.getString(RemoteShellPolicy.REMOTE_UI_PREFERENCE_KEY, null))) {
            prefs.edit().putString(RemoteShellPolicy.REMOTE_UI_PREFERENCE_KEY, forced).commit();
        }
        if (webView == null || bundledUrl == null || bundledUrl.isEmpty()) return;
        String paired = prefs.getString(RemoteShellPolicy.ADDON_BASE_URL_KEY, null);
        if (!RemoteShellPolicy.shouldReturnToBundled(
            webView.getUrl(),
            paired,
            bundledUrl,
            RemoteShellPolicy.REMOTE_UI_ENABLED
        )) {
            return;
        }
        RemoteShellState.setRemoteLoadActive(false);
        webView.loadUrl(bundledUrl);
    }
}
