package com.sachshaus.beacon;

import java.net.URI;
import java.util.Locale;

/**
 * Which documents the WebView may show.
 *
 * <p>The bundled shell and one paired {@code https} origin stay in the app. A
 * paired {@code http} origin is not loaded: that document is not a secure
 * context, so Calls and Pop In would have no camera or microphone. The
 * built-in UI on {@code https://localhost} stays. Any other {@code http} URL
 * is refused, so cleartext is not opened for an arbitrary host. Other
 * {@code https} URLs are left to Capacitor, which opens them in the system
 * browser instead of giving them the native bridge. Deep-link strings are not
 * interpreted here; the shell never navigates to one.
 *
 * <p>Keep this in step with {@code documentNavigation} in
 * {@code src/native/remote-ui.ts}.
 */
public final class RemoteShellPolicy {

    public enum Navigation {
        /** Load in the WebView. The native bridge may be injected. */
        ALLOW,
        /** Do not load. Do not hand the URL to the system browser. */
        BLOCK,
        /** Capacitor's default: https leaves the app, data and blob stay. */
        DEFER
    }

    private RemoteShellPolicy() {}

    public static Navigation navigationDecision(String url, String pairedOrigin, String localUrl) {
        if (url == null || url.isEmpty() || url.indexOf('\\') >= 0 || url.indexOf('@') >= 0) {
            return Navigation.BLOCK;
        }
        URI parsed;
        try {
            parsed = URI.create(url.trim());
        } catch (IllegalArgumentException ex) {
            return Navigation.BLOCK;
        }
        String scheme = parsed.getScheme();
        if (scheme == null) return Navigation.BLOCK;
        scheme = scheme.toLowerCase(Locale.ROOT);
        if ("data".equals(scheme) || "blob".equals(scheme)) return Navigation.DEFER;
        if (parsed.getUserInfo() != null) return Navigation.BLOCK;
        String key = originKey(parsed);
        if (key == null) return Navigation.BLOCK;
        if (isShellOrigin(key) || (localUrl != null && key.equals(originKey(localUrl)))) {
            return Navigation.ALLOW;
        }
        String paired = pairedHttpOrigin(pairedOrigin);
        if (paired != null && paired.equals(key)) {
            if (paired.startsWith("https://")) return Navigation.ALLOW;
            return Navigation.BLOCK;
        }
        if ("http".equals(scheme)) return Navigation.BLOCK;
        if ("https".equals(scheme)) return Navigation.DEFER;
        return Navigation.BLOCK;
    }

    /** http(s) origin the user paired, or null when the string is not one. */
    public static String pairedHttpOrigin(String value) {
        String key = originKey(value);
        if (key == null) return null;
        if (!key.startsWith("http://") && !key.startsWith("https://")) return null;
        return key;
    }

    public static boolean isShellOrigin(String originKey) {
        return "https://localhost".equals(originKey)
            || "http://localhost".equals(originKey)
            || "capacitor://localhost".equals(originKey)
            || "beacon://localhost".equals(originKey);
    }

    /** Scheme, host, and non-default port. Null when the value is not an origin we understand. */
    public static String originKey(String value) {
        if (value == null || value.trim().isEmpty() || value.indexOf('\\') >= 0 || value.indexOf('@') >= 0) {
            return null;
        }
        try {
            return originKey(URI.create(value.trim()));
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static String originKey(URI uri) {
        if (uri.getUserInfo() != null) return null;
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null || host.isEmpty()) return null;
        scheme = scheme.toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme) && !"capacitor".equals(scheme) && !"beacon".equals(scheme)) {
            return null;
        }
        host = host.toLowerCase(Locale.ROOT);
        String hostPart = host.indexOf(':') >= 0 ? "[" + host + "]" : host;
        int port = uri.getPort();
        if (port == -1 || ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443)) {
            return scheme + "://" + hostPart;
        }
        return scheme + "://" + hostPart + ":" + port;
    }

    /**
     * Set on {@code window} by the bridge script before the app bundle runs.
     * Keep equal to {@code ANDROID_SHELL_FLAG} in {@code src/native/android-shell.ts}.
     */
    public static final String ANDROID_SHELL_FLAG = "__beaconAndroidShell";

    /**
     * Opens the one-shot guard and sets the shell flag before the Capacitor
     * script. The caller closes the {@code if} with {@code }}.
     */
    public static String bridgeScriptPrefix() {
        return "if(!window.__beaconBridgeInjected){window.__beaconBridgeInjected=1;window."
            + ANDROID_SHELL_FLAG
            + "=1;";
    }

    /**
     * Insert the bridge script after {@code <head>}. Escapes {@code </} so the
     * script cannot close the HTML tag. A second injection is a no-op.
     * The shell flag is assigned before the Capacitor script, and the script
     * tag is the first child of {@code <head>} when that tag exists, so it
     * runs before a deferred module in the app bundle.
     */
    public static String injectBridgeScript(String html, String script) {
        if (html == null || script == null || script.isEmpty()) return html;
        String escaped = script.replace("</", "<\\/");
        String tag = "<script type=\"text/javascript\">"
            + bridgeScriptPrefix()
            + escaped
            + "}</script>";
        int head = indexOfIgnoreCase(html, "<head>");
        if (head >= 0) {
            int at = head + "<head>".length();
            return html.substring(0, at) + tag + html.substring(at);
        }
        int close = indexOfIgnoreCase(html, "</head>");
        if (close >= 0) return html.substring(0, close) + tag + html.substring(close);
        return tag + html;
    }

    private static int indexOfIgnoreCase(String haystack, String needle) {
        return haystack.toLowerCase(Locale.ROOT).indexOf(needle.toLowerCase(Locale.ROOT));
    }

    /**
     * Remote documents stay off until {@code androidBridge} exists on the
     * paired origin. Keep equal to {@code REMOTE_UI_ENABLED} in
     * {@code src/native/remote-ui.ts} and {@code RemoteShellPlugin.swift}.
     */
    public static final boolean REMOTE_UI_ENABLED = false;

    /** Capacitor Preferences file. Keys match the JavaScript storage keys. */
    public static final String CAPACITOR_PREFERENCES = "CapacitorStorage";
    public static final String ADDON_BASE_URL_KEY = "beacon_addon_base_url";
    public static final String REMOTE_UI_PREFERENCE_KEY = "beacon_remote_ui";

    /**
     * {@code off} while remote UI is disabled, so a later re-enable does not
     * inherit a stuck {@code on}. {@code null} means leave the stored value.
     */
    public static String storedRemoteUiPreference(boolean remoteUiEnabled) {
        return remoteUiEnabled ? null : "off";
    }

    /**
     * True when startup or resume must load the bundled UI. The current
     * document is the paired origin and remote UI is off. The bundled page,
     * a missing pairing, and an enabled remote UI stay where they are.
     */
    public static boolean shouldReturnToBundled(
        String currentUrl,
        String pairedOrigin,
        String bundledOrigin,
        boolean remoteUiEnabled
    ) {
        if (remoteUiEnabled) return false;
        String current = originKey(currentUrl);
        String paired = pairedHttpOrigin(pairedOrigin);
        if (current == null || paired == null || !current.equals(paired)) return false;
        String bundled = originKey(bundledOrigin);
        if (bundled != null && bundled.equals(current)) return false;
        return true;
    }
}
