import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sachshaus.beacon',
  appName: 'Beacon',
  webDir: 'dist',
  server: {
    // Production boots the bundled SPA (pairing screen and offline fallback).
    // After pairing, the native shell navigates to the stored Beacon origin.
    // Do not set `url` here: that host is chosen on the device, not at build time.
    // Do not set allowNavigation to '*'. A wildcard would let any page in the
    // WebView receive the native bridge. RemoteShell allows one paired origin.
    // For development, uncomment the url below to use live reload:
    // url: 'http://YOUR_LOCAL_IP:3000',
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 1500,
      backgroundColor: '#faf9f6',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#faf9f6',
      // Draw under the status bar; Capacitor SystemBars pads the WebView
      // parent for system bars. Pair with EdgeToEdge in MainActivity so the
      // nav-bar inset is not reserved twice (empty strip above the bar).
      overlaysWebView: true,
    },
    SystemBars: {
      style: 'LIGHT',
      insetsHandling: 'css',
    },
    // resize is the iOS mode. 'body' rewrites document.body on every
    // keyboard frame, which shoves focused fields around. 'native' lets
    // WKWebView resize instead.
    // resizeOnFullScreen is the Android mode. When it is true the plugin
    // sets the WebView height from the visible display frame on each IME
    // animation. On a foldable that height collapses: the cover screen
    // goes fully black, and the inner screen blacks out along the bottom
    // while the focused field jumps to the top. Leave it off and let
    // MainActivity's adjustResize plus the system IME insets keep the
    // field in view.
    Keyboard: {
      resize: 'native',
      resizeOnFullScreen: false,
    },
  },
  ios: {
    contentInset: 'automatic',
    preferredContentMode: 'mobile',
    scheme: 'Beacon',
  },
  android: {
    backgroundColor: '#faf9f6',
    // The bundled page is served from https://localhost. Direct Home Assistant
    // mode calls plain http on the LAN (http://homeassistant.local:8123), and
    // the WebView blocks those requests as mixed content unless this is on.
    // An http pairing stays on this page and still calls the server over http.
    allowMixedContent: true,
    // On every page this WebView loads, including a paired server origin.
    // Capacitor's WebMessageListener does not expose window.androidBridge
    // there, so Capacitor.getPlatform() can return "web". holdToTalkAvailable()
    // treats this suffix as the Android shell. Keep it equal to
    // ANDROID_SHELL_UA_TOKEN in src/native/android-shell.ts.
    appendUserAgent: 'BeaconAndroidShell',
  },
};

export default config;
