package com.sachshaus.beacon;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/**
 * Process-wide paired origin for the WebView client and the media permission
 * check. The JavaScript shell sets it after reading the stored add-on URL.
 * It is not read from an intent or a query parameter.
 */
public final class RemoteShellState {

    public enum Injection {
        NONE,
        DOCUMENT_START,
        HTML
    }

    private static volatile String pairedOrigin;
    private static volatile Injection injection = Injection.NONE;
    private static volatile boolean remoteLoadActive;
    private static volatile boolean loadFailed;
    private static volatile String bridgeScript;
    private static final Set<String> documentStartOrigins = Collections.synchronizedSet(new HashSet<String>());

    private RemoteShellState() {}

    public static void setPairedOrigin(String origin) {
        pairedOrigin = origin;
    }

    public static String getPairedOrigin() {
        return pairedOrigin;
    }

    public static void setInjection(Injection mode) {
        injection = mode == null ? Injection.NONE : mode;
    }

    public static Injection getInjection() {
        return injection;
    }

    public static void setBridgeScript(String script) {
        bridgeScript = script;
    }

    public static String getBridgeScript() {
        return bridgeScript;
    }

    public static boolean alreadyDocumentStarted(String origin) {
        return origin != null && documentStartOrigins.contains(origin);
    }

    public static void markDocumentStarted(String origin) {
        if (origin != null) documentStartOrigins.add(origin);
    }

    public static void setRemoteLoadActive(boolean active) {
        remoteLoadActive = active;
    }

    public static boolean isRemoteLoadActive() {
        return remoteLoadActive;
    }

    public static void noteLoadFailure() {
        loadFailed = true;
    }

    /** True once, then cleared. The bundled page reads this on the next boot. */
    public static boolean consumeLoadFailure() {
        if (!loadFailed) return false;
        loadFailed = false;
        return true;
    }
}
