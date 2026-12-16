/**
 * Capacitor plugin that loads the paired Beacon origin inside the WebView.
 *
 * Android injects the native bridge only into that origin (document-start
 * script, or the HTML response on older WebViews). iOS injects the bridge
 * into every main frame, so the same plugin refuses every other document
 * navigation. Neither platform is given a wildcard allowNavigation list.
 */
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { getDeviceSessionToken } from '../api/device-session';
import {
  REMOTE_UI_PROBE_TIMEOUT_MS,
  canonicalOrigin,
  interpretProbe,
  nativeBridgeProbeUrl,
  type ProbeResult,
} from './remote-ui';

interface RemoteShellPlugin {
  prepare(options: { origin: string }): Promise<{ injected: boolean }>;
  load(options: { url: string }): Promise<void>;
  loadBundled(): Promise<void>;
  consumeLoadFailure(): Promise<{ failed: boolean }>;
}

const RemoteShell = registerPlugin<RemoteShellPlugin>('RemoteShell');

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function probeNativeBridge(
  base: string,
  timeoutMs = REMOTE_UI_PROBE_TIMEOUT_MS,
): Promise<ProbeResult> {
  const url = nativeBridgeProbeUrl(base);
  if (!url) return { ok: false, reason: 'unreachable' };
  const token = getDeviceSessionToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const response = await withTimeout(
      CapacitorHttp.get({
        url,
        headers,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        disableRedirects: true,
        responseType: 'text',
      }),
      timeoutMs + 500,
    );
    return interpretProbe({
      status: typeof response.status === 'number' ? response.status : null,
      data: response.data,
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.message === 'timeout';
    return interpretProbe({ status: null, data: null, timedOut });
  }
}

/** Navigate the WebView to a URL this shell already decided is the paired origin. */
export async function openRemoteUi(url: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  const origin = canonicalOrigin(url);
  if (!origin || !origin.startsWith('https://')) return false;
  try {
    const prepared = await RemoteShell.prepare({ origin });
    if (!prepared?.injected) return false;
    await RemoteShell.load({ url });
    return true;
  } catch {
    return false;
  }
}

export async function loadBundledUi(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await RemoteShell.loadBundled();
    return true;
  } catch {
    return false;
  }
}

export async function consumeRemoteLoadFailure(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const result = await RemoteShell.consumeLoadFailure();
    return !!result?.failed;
  } catch {
    return false;
  }
}
