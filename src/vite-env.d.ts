/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HA_URL: string;
  readonly VITE_HA_TOKEN: string;
  /** Set only by `vite build --mode demo` for docs screenshots. */
  readonly VITE_DEMO?: string;
  /** Public Google iOS OAuth client ID. Unset hides Google sign-in on iOS. */
  readonly VITE_GOOGLE_IOS_CLIENT_ID?: string;
  /** Public Google Android OAuth client ID. Unset hides Google sign-in on Android. */
  readonly VITE_GOOGLE_ANDROID_CLIENT_ID?: string;
  /** Public Microsoft Entra application (client) ID. Unset hides Outlook sign-in. */
  readonly VITE_MICROSOFT_CLIENT_ID?: string;
  /**
   * Enable direct iCloud CalDAV sign-in in on-device mode.
   * Off unless set to 1/true/yes/on. Public Android and web builds leave this unset;
   * the iOS TestFlight workflow sets it.
   */
  readonly VITE_DIRECT_ICLOUD?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Injected at build time by vite.config.ts from beacon/config.yaml's `version:` field. */
declare const __APP_VERSION__: string;
