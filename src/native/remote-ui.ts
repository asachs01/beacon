/**
 * Decide when the Capacitor shell shows the paired Beacon server's UI.
 *
 * The APK always boots the bundled SPA. That copy is the pairing screen and
 * the offline fallback. `REMOTE_UI_ENABLED` is false until the paired page
 * has the Capacitor bridge (`androidBridge` on Android is registered only
 * for https://localhost). While it is false, http and https pairings both
 * stay on the built-in UI. The probe and the navigation rules below stay
 * in place so turning the constant on is the whole switch.
 *
 * An http pairing stays on the bundled https://localhost page even after
 * that: a LAN http document is not a secure context, so Calls and Pop In
 * would have no camera or microphone.
 *
 * The only remote origin is the URL the user stored while pairing
 * (`beacon_addon_base_url`). Launch URLs, deep links, and query parameters
 * cannot choose it. See docs-site `reference/native-bridge`.
 *
 * Keep this constant equal to `REMOTE_UI_ENABLED` in
 * `RemoteShellPolicy.java` and `RemoteShellPlugin.swift`.
 */
export const REMOTE_UI_ENABLED = false;

export const NATIVE_BRIDGE_VERSION = 1;
/** Inclusive range of server `bridge` values this shell can host. */
export const NATIVE_BRIDGE_MIN = 1;
export const NATIVE_BRIDGE_MAX = 1;

/** How long the shell waits for GET /beacon-api/native-bridge. */
export const REMOTE_UI_PROBE_TIMEOUT_MS = 8000;

export const REMOTE_UI_PREFERENCE_KEY = 'beacon_remote_ui';

const SHELL_ORIGINS = [
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'beacon://localhost',
];

export type ProbeFailure = 'timeout' | 'unreachable' | 'too-old' | 'too-new' | 'incompatible';

export type ProbeResult =
  | { ok: true; bridge: number }
  | { ok: false; reason: ProbeFailure; bridge?: number };

export interface ProbeResponse {
  status: number | null;
  data: unknown;
  timedOut?: boolean;
}

export type RemoteUiSkipReason =
  | 'not-native'
  | 'no-addon'
  | 'bridge'
  | 'insecure'
  | 'preference-off'
  | 'already-remote'
  | 'bypass';

export type RemoteUiPlan =
  | { action: 'skip'; reason: RemoteUiSkipReason }
  | { action: 'probe'; base: string };

export interface RemoteUiContext {
  native: boolean;
  addonBase: string | null;
  /** Stored preference `off`. Missing means on for a paired install. */
  preferenceOff: boolean;
  pageOrigin: string;
  bypassThisLaunch: boolean;
  /**
   * Defaults to {@link REMOTE_UI_ENABLED}. Tests pass true to exercise the
   * probe without flipping the constant the shell ships with.
   */
  remoteUiEnabled?: boolean;
}

function readBridgeValue(data: unknown): number | null {
  let value = data;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
      value = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  const bridge = (value as { bridge?: unknown }).bridge;
  if (typeof bridge !== 'number' || !Number.isInteger(bridge)) return null;
  return bridge;
}

/**
 * Map a handshake response to navigate vs fallback.
 * A 200 HTML body (an older server serving the SPA for an unknown path)
 * is too old, not a network failure.
 */
export function interpretProbe(response: ProbeResponse): ProbeResult {
  if (response.timedOut) return { ok: false, reason: 'timeout' };
  if (response.status == null || response.status === 0) return { ok: false, reason: 'unreachable' };
  if (response.status === 404) return { ok: false, reason: 'too-old' };
  if (response.status !== 200) return { ok: false, reason: 'unreachable' };
  const bridge = readBridgeValue(response.data);
  if (bridge == null) return { ok: false, reason: 'too-old' };
  if (bridge < NATIVE_BRIDGE_MIN) return { ok: false, reason: 'too-old', bridge };
  if (bridge > NATIVE_BRIDGE_MAX) return { ok: false, reason: 'too-new', bridge };
  return { ok: true, bridge };
}

/**
 * Origin key: scheme, host, and non-default port. No path, query, or userinfo.
 * Returns null for anything the shell must not treat as a document origin.
 */
export function canonicalOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw || raw.includes('\\') || raw.includes('@')) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password) return null;
  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'capacitor:' && protocol !== 'beacon:') {
    return null;
  }
  // Some runtimes include the brackets in hostname for IPv6; others do not.
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return null;
  const scheme = protocol.slice(0, -1);
  const port = parsed.port;
  const hostPart = host.includes(':') ? `[${host}]` : host;
  if (!port) return `${scheme}://${hostPart}`;
  return `${scheme}://${hostPart}:${port}`;
}

export function isShellOrigin(origin: string | null | undefined): boolean {
  const key = canonicalOrigin(origin);
  if (!key) return false;
  return SHELL_ORIGINS.includes(key);
}

export function addonOriginKey(base: string | null | undefined): string | null {
  const key = canonicalOrigin(base);
  if (!key) return null;
  if (!key.startsWith('http://') && !key.startsWith('https://')) return null;
  return key;
}

/**
 * Remote UI is loaded only from an https pairing (for example the add-on on
 * port 3443). A plain http origin is not a secure context on a LAN address:
 * `navigator.mediaDevices` is missing, so Calls and Pop In cannot open the
 * camera or microphone. The shell stays on the built-in https://localhost page.
 */
export function remoteUiSchemeAllowed(base: string | null | undefined): boolean {
  const key = addonOriginKey(base);
  return !!key && key.startsWith('https://');
}

export function pageIsRemoteUi(pageOrigin: string, addonBase: string | null): boolean {
  const addon = addonOriginKey(addonBase);
  const page = canonicalOrigin(pageOrigin);
  return !!addon && page === addon;
}

/**
 * Document navigation the WebView may keep. Shell origins and the one paired
 * https origin stay in the app. A paired http origin is refused, as is any
 * other cleartext URL. Other https is not an in-app navigation; the native
 * layer opens it outside the WebView.
 */
export type DocumentNavigation = 'allow' | 'block' | 'external';

export function documentNavigation(url: string, pairedBase: string | null, localUrl?: string | null): DocumentNavigation {
  if (!url || url.includes('\\') || url.includes('@')) return 'block';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'block';
  }
  const protocol = parsed.protocol.toLowerCase();
  if (protocol === 'data:' || protocol === 'blob:') return 'external';
  const key = canonicalOrigin(url);
  if (!key) return 'block';
  if (isShellOrigin(key) || (localUrl && key === canonicalOrigin(localUrl))) return 'allow';
  const paired = addonOriginKey(pairedBase);
  if (paired && key === paired) {
    if (paired.startsWith('https://')) return 'allow';
    return 'block';
  }
  if (protocol === 'http:') return 'block';
  if (protocol === 'https:') return 'external';
  return 'block';
}

/**
 * URL of the paired server's UI. `displayMemberId` is the only query value
 * copied, so Kid Display survives the origin change. Search and hash on the
 * stored base are dropped.
 */
export function buildRemoteUiUrl(base: string, displayMemberId: string | null): string | null {
  if (!addonOriginKey(base)) return null;
  let parsed: URL;
  try {
    parsed = new URL(base.trim());
  } catch {
    return null;
  }
  parsed.search = '';
  parsed.hash = '';
  const id = displayMemberId?.trim();
  if (id) parsed.searchParams.set('display', id);
  return parsed.toString();
}

/** Handshake URL on the stored base, including an ingress path prefix. */
export function nativeBridgeProbeUrl(base: string): string | null {
  if (!addonOriginKey(base)) return null;
  let parsed: URL;
  try {
    parsed = new URL(base.trim());
  } catch {
    return null;
  }
  const prefix = parsed.pathname.replace(/\/$/, '');
  parsed.pathname = `${prefix}/beacon-api/native-bridge`;
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

/**
 * Deep links and page query strings never select the server. `launchUrl` and
 * `pageSearch` are part of the signature so callers cannot "just this once"
 * forward them into the navigation URL.
 */
export function resolveNavigationTarget(input: {
  storedBase: string;
  displayMemberId: string | null;
  launchUrl?: string | null;
  pageSearch?: string;
}): string | null {
  void input.launchUrl;
  void input.pageSearch;
  return buildRemoteUiUrl(input.storedBase, input.displayMemberId);
}

export function planRemoteUi(ctx: RemoteUiContext): RemoteUiPlan {
  const enabled = ctx.remoteUiEnabled ?? REMOTE_UI_ENABLED;
  if (!ctx.native) return { action: 'skip', reason: 'not-native' };
  if (!ctx.addonBase || !addonOriginKey(ctx.addonBase)) return { action: 'skip', reason: 'no-addon' };
  if (!enabled) return { action: 'skip', reason: 'bridge' };
  if (!remoteUiSchemeAllowed(ctx.addonBase)) return { action: 'skip', reason: 'insecure' };
  if (pageIsRemoteUi(ctx.pageOrigin, ctx.addonBase)) return { action: 'skip', reason: 'already-remote' };
  if (ctx.preferenceOff) return { action: 'skip', reason: 'preference-off' };
  if (ctx.bypassThisLaunch) return { action: 'skip', reason: 'bypass' };
  return { action: 'probe', base: ctx.addonBase };
}

/** Missing preference is on. Only the explicit value `off` stays on the bundled UI. */
export function remoteUiPreferenceOff(stored: string | null | undefined): boolean {
  return stored === 'off';
}

/**
 * `off` while remote UI is disabled, so a later re-enable does not inherit a
 * stuck `on` from 1.67. `null` means leave the stored value alone.
 */
export function remoteUiPreferenceToStore(enabled = REMOTE_UI_ENABLED): 'off' | null {
  return enabled ? null : 'off';
}
