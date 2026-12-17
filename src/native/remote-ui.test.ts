import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  NATIVE_BRIDGE_MAX,
  NATIVE_BRIDGE_MIN,
  NATIVE_BRIDGE_VERSION,
  REMOTE_UI_ENABLED,
  addonOriginKey,
  buildRemoteUiUrl,
  canonicalOrigin,
  documentNavigation,
  interpretProbe,
  nativeBridgeProbeUrl,
  pageIsRemoteUi,
  planRemoteUi,
  remoteUiPreferenceOff,
  remoteUiPreferenceToStore,
  remoteUiSchemeAllowed,
  resolveNavigationTarget,
} from './remote-ui';

const require = createRequire(import.meta.url);
const serverBridge = require('../../lib/native-bridge.cjs') as {
  NATIVE_BRIDGE_VERSION: number;
  nativeBridgeDocument: () => { bridge: number };
};

const HTTP_PAIRED = 'http://homeassistant.local:3000';
const PAIRED = 'https://homeassistant.local:3443';
const PAGE = 'https://localhost';

function ctx(patch: Partial<Parameters<typeof planRemoteUi>[0]> = {}) {
  return {
    native: true,
    addonBase: PAIRED,
    preferenceOff: false,
    pageOrigin: PAGE,
    bypassThisLaunch: false,
    ...patch,
  };
}

describe('native bridge handshake', () => {
  it('ships a server bridge version this shell accepts', () => {
    expect(serverBridge.nativeBridgeDocument()).toEqual({ bridge: serverBridge.NATIVE_BRIDGE_VERSION });
    expect(serverBridge.NATIVE_BRIDGE_VERSION).toBe(NATIVE_BRIDGE_VERSION);
    expect(serverBridge.NATIVE_BRIDGE_VERSION).toBeGreaterThanOrEqual(NATIVE_BRIDGE_MIN);
    expect(serverBridge.NATIVE_BRIDGE_VERSION).toBeLessThanOrEqual(NATIVE_BRIDGE_MAX);
  });

  it('accepts only an integer bridge inside the shell range', () => {
    expect(interpretProbe({ status: 200, data: { bridge: 1 } })).toEqual({ ok: true, bridge: 1 });
    expect(interpretProbe({ status: 200, data: '{"bridge":1}' })).toEqual({ ok: true, bridge: 1 });
    expect(interpretProbe({ status: 200, data: '<!doctype html><html></html>' }).ok).toBe(false);
    expect(interpretProbe({ status: 200, data: '<!doctype html>' })).toMatchObject({ reason: 'too-old' });
    expect(interpretProbe({ status: 200, data: { bridge: 0 } })).toMatchObject({ reason: 'too-old' });
    expect(interpretProbe({ status: 200, data: { bridge: 2 } })).toMatchObject({ reason: 'too-new', bridge: 2 });
    expect(interpretProbe({ status: 200, data: { bridge: 1.5 } })).toMatchObject({ reason: 'too-old' });
    expect(interpretProbe({ status: 200, data: { bridge: '1' } })).toMatchObject({ reason: 'too-old' });
    expect(interpretProbe({ status: 404, data: { bridge: 1 } })).toMatchObject({ reason: 'too-old' });
    expect(interpretProbe({ status: 401, data: { error: 'pairing_required' } })).toMatchObject({ reason: 'unreachable' });
    expect(interpretProbe({ status: 500, data: null })).toMatchObject({ reason: 'unreachable' });
    expect(interpretProbe({ status: null, data: null })).toMatchObject({ reason: 'unreachable' });
    expect(interpretProbe({ status: 0, data: null })).toMatchObject({ reason: 'unreachable' });
    expect(interpretProbe({ status: 200, data: { bridge: 1 }, timedOut: true })).toMatchObject({ reason: 'timeout' });
  });
});

describe('remote UI origin', () => {
  it('canonicalizes scheme, host, and port and drops path and userinfo', () => {
    expect(canonicalOrigin('http://HomeAssistant.local:3000/ingress')).toBe(HTTP_PAIRED);
    expect(canonicalOrigin('https://localhost/')).toBe('https://localhost');
    expect(canonicalOrigin('https://localhost:443/app')).toBe('https://localhost');
    expect(canonicalOrigin('http://192.168.1.20:3000')).toBe('http://192.168.1.20:3000');
    expect(canonicalOrigin('http://[::1]:3000/')).toBe('http://[::1]:3000');
    expect(canonicalOrigin('capacitor://localhost')).toBe('capacitor://localhost');
    expect(canonicalOrigin('beacon://localhost/index.html')).toBe('beacon://localhost');
    expect(canonicalOrigin('http://user:secret@homeassistant.local:3000')).toBeNull();
    expect(canonicalOrigin('http://homeassistant.local:3000\\@evil.example')).toBeNull();
    expect(canonicalOrigin('javascript:alert(1)')).toBeNull();
    expect(canonicalOrigin('file:///android_asset/index.html')).toBeNull();
    expect(canonicalOrigin('intent://homeassistant.local#Intent;scheme=http;end')).toBeNull();
    expect(addonOriginKey('capacitor://localhost')).toBeNull();
  });

  it('keeps only the shell and the paired origin inside the WebView', () => {
    expect(documentNavigation('https://localhost/settings', PAIRED, 'https://localhost')).toBe('allow');
    expect(documentNavigation(`${PAIRED}/?display=ada`, PAIRED)).toBe('allow');
    expect(documentNavigation(`${PAIRED}/assets/index.js`, PAIRED)).toBe('allow');
    expect(documentNavigation(`${HTTP_PAIRED}/?display=ada`, HTTP_PAIRED)).toBe('block');
    expect(documentNavigation(`${HTTP_PAIRED}/assets/index.js`, HTTP_PAIRED)).toBe('block');
    expect(documentNavigation('http://127.0.0.1:3000/', 'http://127.0.0.1:3000')).toBe('block');
    expect(documentNavigation('https://homeassistant.local:3000/', PAIRED)).toBe('external');
    expect(documentNavigation('http://homeassistant.local:3001/', PAIRED)).toBe('block');
    expect(documentNavigation('http://homeassistant.local:3000.evil.com/', PAIRED)).toBe('block');
    expect(documentNavigation('http://evil.example/', PAIRED)).toBe('block');
    expect(documentNavigation('http://user@homeassistant.local:3000/', PAIRED)).toBe('block');
    expect(documentNavigation('https://github.com/asachs01/beacon', PAIRED)).toBe('external');
    expect(documentNavigation('javascript:alert(1)', PAIRED)).toBe('block');
    expect(documentNavigation('blob:https://localhost/uuid', PAIRED)).toBe('external');
    expect(pageIsRemoteUi(PAIRED, PAIRED)).toBe(true);
    expect(pageIsRemoteUi(HTTP_PAIRED, HTTP_PAIRED)).toBe(true);
    expect(pageIsRemoteUi('https://localhost', PAIRED)).toBe(false);
    expect(pageIsRemoteUi('http://homeassistant.local:3000.evil.com', HTTP_PAIRED)).toBe(false);
    expect(remoteUiSchemeAllowed(PAIRED)).toBe(true);
    expect(remoteUiSchemeAllowed(HTTP_PAIRED)).toBe(false);
    expect(remoteUiSchemeAllowed('http://192.168.1.20:3000')).toBe(false);
    expect(remoteUiSchemeAllowed('http://localhost:3000')).toBe(false);
    expect(remoteUiSchemeAllowed('capacitor://localhost')).toBe(false);
  });

  it('builds the server UI URL from the stored base and the display id only', () => {
    expect(buildRemoteUiUrl(`${PAIRED}/`, null)).toBe(`${PAIRED}/`);
    expect(buildRemoteUiUrl(`${PAIRED}/?next=http://evil.example#frag`, 'ada')).toBe(`${PAIRED}/?display=ada`);
    expect(buildRemoteUiUrl(PAIRED, 'ada&next=http://evil.example')).toBe(
      `${PAIRED}/?display=ada%26next%3Dhttp%3A%2F%2Fevil.example`,
    );
    expect(buildRemoteUiUrl(HTTP_PAIRED, null)).toBe(`${HTTP_PAIRED}/`);
    const ingress = 'http://192.168.1.20:8123/api/hassio_ingress/token';
    expect(buildRemoteUiUrl(ingress, 'sam')).toBe(`${ingress}?display=sam`);
    expect(nativeBridgeProbeUrl(ingress)).toBe(`${ingress}/beacon-api/native-bridge`);
    expect(nativeBridgeProbeUrl(`${PAIRED}/`)).toBe(`${PAIRED}/beacon-api/native-bridge`);
    expect(buildRemoteUiUrl('http://user@homeassistant.local:3000', 'ada')).toBeNull();
    expect(buildRemoteUiUrl('https://evil.example/?url=http://homeassistant.local:3000', null)).toBe(
      'https://evil.example/',
    );
    expect(resolveNavigationTarget({
      storedBase: PAIRED,
      displayMemberId: 'ada',
      launchUrl: 'http://evil.example/phish',
      pageSearch: '?url=http://evil.example&redirect=http://evil.example',
    })).toBe(`${PAIRED}/?display=ada`);
  });
});

describe('remote UI fallback decisions', () => {
  it('keeps every pairing on the built-in UI until the bridge constant is on', () => {
    expect(REMOTE_UI_ENABLED).toBe(false);
    expect(planRemoteUi(ctx())).toEqual({ action: 'skip', reason: 'bridge' });
    expect(planRemoteUi(ctx({ preferenceOff: false }))).toEqual({ action: 'skip', reason: 'bridge' });
    expect(planRemoteUi(ctx({ addonBase: HTTP_PAIRED }))).toEqual({ action: 'skip', reason: 'bridge' });
    expect(planRemoteUi(ctx({ addonBase: 'http://192.168.1.20:3000' }))).toEqual({ action: 'skip', reason: 'bridge' });
    expect(planRemoteUi(ctx({ pageOrigin: PAIRED }))).toEqual({ action: 'skip', reason: 'bridge' });
    expect(remoteUiPreferenceToStore()).toBe('off');
    expect(remoteUiPreferenceToStore(false)).toBe('off');
    expect(remoteUiPreferenceToStore(true)).toBeNull();
  });

  it('probes only a paired native shell that is still on the bundled UI', () => {
    const on = { remoteUiEnabled: true as const };
    expect(planRemoteUi(ctx(on))).toEqual({ action: 'probe', base: PAIRED });
    expect(planRemoteUi(ctx({ ...on, addonBase: HTTP_PAIRED }))).toEqual({ action: 'skip', reason: 'insecure' });
    expect(planRemoteUi(ctx({ ...on, addonBase: 'http://192.168.1.20:3000' }))).toEqual({ action: 'skip', reason: 'insecure' });
    expect(planRemoteUi(ctx({ ...on, addonBase: 'http://localhost:3000', pageOrigin: 'http://localhost:3000' }))).toEqual({
      action: 'skip',
      reason: 'insecure',
    });
    expect(planRemoteUi(ctx({ ...on, native: false }))).toEqual({ action: 'skip', reason: 'not-native' });
    expect(planRemoteUi(ctx({ ...on, addonBase: null }))).toEqual({ action: 'skip', reason: 'no-addon' });
    expect(planRemoteUi(ctx({ ...on, addonBase: 'not a url' }))).toEqual({ action: 'skip', reason: 'no-addon' });
    expect(planRemoteUi(ctx({ ...on, pageOrigin: PAIRED }))).toEqual({ action: 'skip', reason: 'already-remote' });
    expect(planRemoteUi(ctx({ ...on, preferenceOff: true }))).toEqual({ action: 'skip', reason: 'preference-off' });
    expect(planRemoteUi(ctx({ ...on, bypassThisLaunch: true }))).toEqual({ action: 'skip', reason: 'bypass' });
  });

  it('ships the same REMOTE_UI_ENABLED flag in the native shells', () => {
    const root = path.resolve(__dirname, '../..');
    const java = readFileSync(
      path.join(root, 'android/app/src/main/java/com/sachshaus/beacon/RemoteShellPolicy.java'),
      'utf8',
    );
    const swift = readFileSync(path.join(root, 'ios/App/App/RemoteShellPlugin.swift'), 'utf8');
    expect(java).toContain('REMOTE_UI_ENABLED = false');
    expect(swift).toContain('REMOTE_UI_ENABLED = false');
    expect(java).toContain('beacon_remote_ui');
    expect(java).toContain('beacon_addon_base_url');
    expect(java).toContain('shouldReturnToBundled');
    expect(swift).toContain('shouldReturnToBundled');
  });

  it('treats a missing preference as on and only off as bundled', () => {
    expect(remoteUiPreferenceOff(null)).toBe(false);
    expect(remoteUiPreferenceOff(undefined)).toBe(false);
    expect(remoteUiPreferenceOff('on')).toBe(false);
    expect(remoteUiPreferenceOff('')).toBe(false);
    expect(remoteUiPreferenceOff('off')).toBe(true);
  });

  it('stays on the bundled UI when the probe fails', () => {
    const failures: ProbeFailure[] = ['timeout', 'unreachable', 'too-old', 'too-new', 'incompatible'];
    for (const reason of failures) {
      const result = interpretProbe(
        reason === 'timeout'
          ? { status: null, data: null, timedOut: true }
          : reason === 'unreachable'
            ? { status: null, data: null }
            : reason === 'too-new'
              ? { status: 200, data: { bridge: 99 } }
              : reason === 'too-old'
                ? { status: 200, data: { bridge: 0 } }
                : { status: 200, data: { nope: true } },
      );
      expect(result.ok, reason).toBe(false);
      if (!result.ok) {
        expect(planRemoteUi(ctx({ remoteUiEnabled: true }))).toEqual({ action: 'probe', base: PAIRED });
        expect(result.reason).toBe(reason === 'incompatible' ? 'too-old' : reason);
      }
    }
  });
});

type ProbeFailure = 'timeout' | 'unreachable' | 'too-old' | 'too-new' | 'incompatible';
