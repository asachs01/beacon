package com.sachshaus.beacon;

import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;

/**
 * Decides which WebView media resources Beacon will grant.
 *
 * <p>Only camera and microphone, and only for the app's own origin. Every
 * other resource and every other origin is denied. This class is pure Java so
 * the rules can run as JVM unit tests.
 */
public final class MediaPermissionPolicy {

    public static final String RESOURCE_VIDEO_CAPTURE = "android.webkit.resource.VIDEO_CAPTURE";
    public static final String RESOURCE_AUDIO_CAPTURE = "android.webkit.resource.AUDIO_CAPTURE";

    public static final String PERMISSION_CAMERA = "android.permission.CAMERA";
    public static final String PERMISSION_RECORD_AUDIO = "android.permission.RECORD_AUDIO";
    public static final String PERMISSION_MODIFY_AUDIO_SETTINGS = "android.permission.MODIFY_AUDIO_SETTINGS";

    private MediaPermissionPolicy() {}

    /**
     * True when {@code requestOrigin} is the same scheme, host, and port as
     * {@code appOrigin}. Paths, queries, and userinfo are ignored. Default
     * ports match an omitted port ({@code https} is 443, {@code http} is 80).
     */
    public static boolean isAppOrigin(String appOrigin, String requestOrigin) {
        URI app = parseOrigin(appOrigin);
        URI request = parseOrigin(requestOrigin);
        if (app == null || request == null) {
            return false;
        }
        if (app.getScheme() == null || app.getHost() == null) {
            return false;
        }
        if (request.getScheme() == null || request.getHost() == null) {
            return false;
        }
        if (!app.getScheme().equalsIgnoreCase(request.getScheme())) {
            return false;
        }
        if (!app.getHost().equalsIgnoreCase(request.getHost())) {
            return false;
        }
        return effectivePort(app) == effectivePort(request);
    }

    /**
     * Camera and microphone for the bundled shell or the one paired Beacon
     * origin. A page from any other origin is denied.
     */
    public static boolean isTrustedPageOrigin(String localOrigin, String pairedOrigin, String requestOrigin) {
        if (isAppOrigin(localOrigin, requestOrigin)) return true;
        if (pairedOrigin == null || pairedOrigin.isEmpty()) return false;
        return isAppOrigin(pairedOrigin, requestOrigin);
    }

    /**
     * Camera and microphone resources from {@code requested}, in request
     * order, with duplicates removed. Any other resource is left out so the
     * caller can deny it.
     */
    public static List<String> grantableResources(String[] requested) {
        if (requested == null || requested.length == 0) {
            return Collections.emptyList();
        }
        List<String> grantable = new ArrayList<>();
        for (String resource : requested) {
            if (RESOURCE_VIDEO_CAPTURE.equals(resource) || RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                if (!grantable.contains(resource)) {
                    grantable.add(resource);
                }
            }
        }
        return Collections.unmodifiableList(grantable);
    }

    /**
     * Android permissions that must already be granted before the WebView may
     * receive {@code resources}. Audio includes {@code MODIFY_AUDIO_SETTINGS}
     * because it is a normal permission the WebView audio path expects.
     */
    public static List<String> androidPermissionsFor(List<String> resources) {
        LinkedHashSet<String> permissions = new LinkedHashSet<>();
        if (resources != null) {
            for (String resource : resources) {
                if (RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                    permissions.add(PERMISSION_CAMERA);
                } else if (RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                    permissions.add(PERMISSION_RECORD_AUDIO);
                    permissions.add(PERMISSION_MODIFY_AUDIO_SETTINGS);
                }
            }
        }
        return Collections.unmodifiableList(new ArrayList<>(permissions));
    }

    private static URI parseOrigin(String value) {
        if (value == null || value.isEmpty()) {
            return null;
        }
        try {
            return URI.create(value.trim());
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static int effectivePort(URI uri) {
        if (uri.getPort() != -1) {
            return uri.getPort();
        }
        String scheme = uri.getScheme();
        if (scheme == null) {
            return -1;
        }
        if ("https".equalsIgnoreCase(scheme)) {
            return 443;
        }
        if ("http".equalsIgnoreCase(scheme)) {
            return 80;
        }
        return -1;
    }
}
