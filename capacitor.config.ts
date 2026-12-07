import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sachshaus.beacon',
  appName: 'Beacon',
  webDir: 'dist',
  server: {
    // In production, load from the local bundle.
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
    // The app page is served from https://localhost. Many Home Assistant
    // installs are plain http on the LAN (http://homeassistant.local:8123),
    // and the WebView blocks those requests as mixed content unless this is on.
    allowMixedContent: true,
  },
};

export default config;
