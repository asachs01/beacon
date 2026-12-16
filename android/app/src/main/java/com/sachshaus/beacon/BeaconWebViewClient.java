package com.sachshaus.beacon;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/**
 * Capacitor's client, plus two Beacon rules: inject the bridge into a paired
 * HTML response on older WebViews, and return to the bundled UI when the
 * paired page itself fails to load.
 */
public class BeaconWebViewClient extends BridgeWebViewClient {

    private final Bridge bridge;

    public BeaconWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        WebResourceResponse injected = RemoteShellInjector.maybeInject(request);
        if (injected != null) return injected;
        return super.shouldInterceptRequest(view, request);
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
        if (request != null && request.isForMainFrame() && RemoteShellState.isRemoteLoadActive()) {
            RemoteShellState.setRemoteLoadActive(false);
            RemoteShellState.noteLoadFailure();
            String local = bridge.getLocalUrl();
            if (local != null && !local.isEmpty()) {
                view.loadUrl(local);
                return;
            }
        }
        super.onReceivedError(view, request, error);
    }
}
