package com.sachshaus.beacon;

import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Register before the bridge is created. The plugin then decides
        // which one origin may stay in the WebView.
        registerPlugin(RemoteShellPlugin.class);
        registerPlugin(DirectHttpPlugin.class);
        // Capacitor 8 SystemBars pads the WebView parent by systemBarsInsets
        // whenever the page lacks viewport-fit=cover (or WebView < 140). Without
        // edge-to-edge the window already excludes the nav bar, so that pad
        // reserves it twice (empty strip above the bar). Enable edge-to-edge
        // first so the single SystemBars pad is correct on old and new WebViews.
        // Do not add viewport-fit=cover: with WebView >= 140 that switches
        // SystemBars to CSS passthrough, and Beacon has no top safe-area pad,
        // so the header would sit under the status bar on modern phones.
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
        // Beacon's dim and screensaver own an idle tablet. Keep the panel on
        // so Android sleep does not blank it before those phases run.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // The bridge loads the page asynchronously, so replacing the client
        // here still happens before page script can call getUserMedia.
        // Camera and microphone are not requested at launch.
        if (bridge == null || bridge.getWebView() == null) {
            return;
        }
        bridge.setWebViewClient(new BeaconWebViewClient(bridge));
        bridge.getWebView().setWebChromeClient(new BeaconMediaWebChromeClient(bridge));
        // Remote audio and video arrive on pc.ontrack, after the tap that
        // started the call. Without this, WebView blocks play() on that
        // async path (outgoing answers and incoming Pop Ins).
        bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
    }
}
