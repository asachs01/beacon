package com.sachshaus.beacon;

import android.util.Log;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Bridge;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Puts the Capacitor bridge on the paired origin and on no other origin.
 *
 * <p>WebView 89+ can run a script at document start for one origin rule.
 * Older WebViews (some sideloaded wall tablets) do not. For those, the main
 * HTML response from the paired origin is fetched once and the same script is
 * inserted after {@code <head>}. Assets are not intercepted.
 */
final class RemoteShellInjector {

    private static final String TAG = "BeaconRemoteShell";

    private RemoteShellInjector() {}

    static boolean prepare(Bridge bridge, String origin) {
        String script = bridgeScript(bridge);
        if (script == null) return false;
        RemoteShellState.setBridgeScript(script);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            if (RemoteShellState.alreadyDocumentStarted(origin) || injectDocumentStart(bridge, origin, script)) {
                RemoteShellState.markDocumentStarted(origin);
                RemoteShellState.setInjection(RemoteShellState.Injection.DOCUMENT_START);
                return true;
            }
        }
        RemoteShellState.setInjection(RemoteShellState.Injection.HTML);
        Log.i(TAG, "Document-start script is unavailable; injecting into the paired HTML response");
        return true;
    }

    private static boolean injectDocumentStart(Bridge bridge, String origin, String script) {
        WebView webView = bridge.getWebView();
        if (webView == null) return false;
        AtomicBoolean ok = new AtomicBoolean(false);
        CountDownLatch latch = new CountDownLatch(1);
        webView.post(() -> {
            try {
                WebViewCompat.addDocumentStartJavaScript(webView, guarded(script), Collections.singleton(origin));
                ok.set(true);
            } catch (RuntimeException ex) {
                Log.w(TAG, "Could not inject the native bridge for " + origin, ex);
            } finally {
                latch.countDown();
            }
        });
        try {
            if (!latch.await(2, TimeUnit.SECONDS)) return false;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return false;
        }
        return ok.get();
    }

    /**
     * Main-frame HTML from the paired origin, with the bridge inserted.
     * Returns null when the WebView should load the URL itself.
     */
    static WebResourceResponse maybeInject(android.webkit.WebResourceRequest request) {
        if (RemoteShellState.getInjection() != RemoteShellState.Injection.HTML) return null;
        if (request == null || !request.isForMainFrame()) return null;
        if (!"GET".equalsIgnoreCase(request.getMethod())) return null;
        String url = request.getUrl() == null ? null : request.getUrl().toString();
        String paired = RemoteShellState.getPairedOrigin();
        String key = RemoteShellPolicy.originKey(url);
        // The shell origin (https://localhost) is allowed to navigate, but its
        // bytes come from Capacitor's local server. Intercepting it would
        // replace the bundled UI.
        if (paired == null || key == null || !paired.equals(key)) return null;
        String script = RemoteShellState.getBridgeScript();
        if (script == null || url == null) return null;
        java.net.HttpURLConnection connection = null;
        try {
            connection = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(8000);
            connection.setRequestMethod("GET");
            int status = connection.getResponseCode();
            if (status != 200) return null;
            String type = connection.getContentType() == null ? "" : connection.getContentType().toLowerCase(Locale.ROOT);
            byte[] body = readFully(connection.getInputStream());
            String mime = type.contains(";") ? type.substring(0, type.indexOf(';')).trim() : type;
            if (mime.isEmpty()) mime = "text/html";
            if (mime.contains("html")) {
                String html = RemoteShellPolicy.injectBridgeScript(new String(body, StandardCharsets.UTF_8), script);
                body = html.getBytes(StandardCharsets.UTF_8);
                mime = "text/html";
            }
            Map<String, String> headers = new HashMap<>();
            headers.put("Content-Type", mime + "; charset=utf-8");
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse(
                mime,
                "utf-8",
                200,
                "OK",
                headers,
                new ByteArrayInputStream(body)
            );
        } catch (Exception ex) {
            Log.w(TAG, "Paired HTML could not be loaded for bridge injection", ex);
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static byte[] readFully(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) >= 0) {
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static String guarded(String script) {
        return "if(!window.__beaconBridgeInjected){window.__beaconBridgeInjected=1;"
            + script.replace("</", "<\\/")
            + "}";
    }

    private static String bridgeScript(Bridge bridge) {
        String cached = RemoteShellState.getBridgeScript();
        if (cached != null) return cached;
        try {
            Method method = Bridge.class.getDeclaredMethod("getJSInjector");
            method.setAccessible(true);
            Object injector = method.invoke(bridge);
            if (injector == null) return null;
            Method getScript = injector.getClass().getMethod("getScriptString");
            Object value = getScript.invoke(injector);
            if (!(value instanceof String) || ((String) value).isEmpty()) return null;
            return (String) value;
        } catch (ReflectiveOperationException ex) {
            Log.w(TAG, "Could not read the Capacitor bridge script", ex);
            return null;
        }
    }
}
