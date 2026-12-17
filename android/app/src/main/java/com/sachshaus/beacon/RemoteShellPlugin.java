package com.sachshaus.beacon;

import android.net.Uri;
import android.util.Log;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Loads the one paired Beacon origin in this WebView, or returns to the
 * bundled shell. {@link #shouldOverrideLoad} refuses every other cleartext
 * document so the native bridge is not handed to another origin.
 */
@CapacitorPlugin(name = "RemoteShell")
public class RemoteShellPlugin extends Plugin {

    private static final String TAG = "BeaconRemoteShell";

    @Override
    public void load() {
        // Cold start. Posted so it runs after Capacitor's own loadUrl, and
        // again on resume in case the WebView restored the paired page.
        returnToBundledIfNeeded();
    }

    @Override
    protected void handleOnResume() {
        returnToBundledIfNeeded();
    }

    private void returnToBundledIfNeeded() {
        Bridge bridge = getBridge();
        if (bridge == null || bridge.getWebView() == null || getContext() == null) return;
        WebView webView = bridge.getWebView();
        String bundled = bridge.getLocalUrl();
        webView.post(() -> RemoteShellRecovery.apply(getContext(), webView, bundled));
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        String origin = RemoteShellPolicy.pairedHttpOrigin(call.getString("origin"));
        if (origin == null || !origin.startsWith("https://")) {
            call.reject("remote UI requires https");
            return;
        }
        RemoteShellState.setPairedOrigin(origin);
        boolean injected = RemoteShellInjector.prepare(getBridge(), origin);
        JSObject result = new JSObject();
        result.put("injected", injected);
        call.resolve(result);
    }

    @PluginMethod
    public void load(PluginCall call) {
        String url = call.getString("url");
        String local = getBridge().getLocalUrl();
        if (RemoteShellPolicy.navigationDecision(url, RemoteShellState.getPairedOrigin(), local)
            != RemoteShellPolicy.Navigation.ALLOW) {
            call.reject("url is not the paired Beacon origin");
            return;
        }
        if (RemoteShellState.getInjection() == RemoteShellState.Injection.NONE) {
            call.reject("native bridge is not available for that origin");
            return;
        }
        getBridge().getWebView().post(() -> {
            RemoteShellState.setRemoteLoadActive(true);
            getBridge().getWebView().loadUrl(url);
        });
        call.resolve();
    }

    @PluginMethod
    public void loadBundled(PluginCall call) {
        RemoteShellState.setRemoteLoadActive(false);
        getBridge().reload();
        call.resolve();
    }

    @PluginMethod
    public void consumeLoadFailure(PluginCall call) {
        JSObject result = new JSObject();
        result.put("failed", RemoteShellState.consumeLoadFailure());
        call.resolve(result);
    }

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        if (url == null) return Boolean.TRUE;
        String local = getBridge() == null ? null : getBridge().getLocalUrl();
        RemoteShellPolicy.Navigation decision = RemoteShellPolicy.navigationDecision(
            url.toString(),
            RemoteShellState.getPairedOrigin(),
            local
        );
        if (decision == RemoteShellPolicy.Navigation.ALLOW) return Boolean.FALSE;
        if (decision == RemoteShellPolicy.Navigation.BLOCK) {
            Log.i(TAG, "Blocked a document navigation that is not the paired Beacon origin");
            return Boolean.TRUE;
        }
        return null;
    }
}
