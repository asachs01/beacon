package com.sachshaus.beacon;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Register before the bridge is created. The plugin then decides
        // which one origin may stay in the WebView.
        registerPlugin(RemoteShellPlugin.class);
        super.onCreate(savedInstanceState);
        // The bridge loads the page asynchronously, so replacing the client
        // here still happens before page script can call getUserMedia.
        // Camera and microphone are not requested at launch.
        if (bridge == null || bridge.getWebView() == null) {
            return;
        }
        bridge.setWebViewClient(new BeaconWebViewClient(bridge));
        bridge.getWebView().setWebChromeClient(new BeaconMediaWebChromeClient(bridge));
    }
}
