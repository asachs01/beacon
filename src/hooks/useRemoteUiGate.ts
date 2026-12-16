import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { getAddonBaseUrl } from '../api/addon-connection';
import { getSecureItem, setSecureItem } from '../api/secure-storage';
import { getFocusMemberId } from '../focus';
import { consumeRemoteLoadFailure, loadBundledUi, openRemoteUi, probeNativeBridge } from '../native/remote-shell';
import {
  REMOTE_UI_ENABLED,
  REMOTE_UI_PREFERENCE_KEY,
  pageIsRemoteUi,
  planRemoteUi,
  remoteUiPreferenceOff,
  remoteUiPreferenceToStore,
  resolveNavigationTarget,
  type ProbeFailure,
  type ProbeResult,
} from '../native/remote-ui';

export interface RemoteUiGateIO {
  probe: (base: string) => Promise<ProbeResult>;
  open: (url: string) => Promise<boolean>;
  loadBundled: () => Promise<boolean>;
  consumeFailure: () => Promise<boolean>;
  isNative: () => boolean;
  addonBase: () => string | null;
  preferenceOff: () => boolean;
  pageOrigin: () => string;
  bypassThisLaunch: () => boolean;
  displayMemberId: () => string | null;
  /** Defaults to {@link REMOTE_UI_ENABLED}. */
  remoteUiEnabled?: boolean;
}

const defaultIO: RemoteUiGateIO = {
  probe: probeNativeBridge,
  open: openRemoteUi,
  loadBundled: loadBundledUi,
  consumeFailure: consumeRemoteLoadFailure,
  isNative: () => Capacitor.isNativePlatform(),
  addonBase: getAddonBaseUrl,
  preferenceOff: () => preferenceOff,
  pageOrigin: () => (typeof window !== 'undefined' ? window.location.origin : ''),
  bypassThisLaunch: () => bypassThisLaunch,
  displayMemberId: getFocusMemberId,
};

let preferenceOff = false;
let bypassThisLaunch = false;

export function isRemoteUiPreferenceOff(): boolean {
  return preferenceOff;
}

export function setRemoteUiPreferenceFlag(off: boolean): void {
  preferenceOff = off;
}

export function bypassRemoteUiForThisLaunch(): void {
  bypassThisLaunch = true;
}

export function resetRemoteUiGateForTests(): void {
  preferenceOff = false;
  bypassThisLaunch = false;
}

export async function loadRemoteUiPreference(): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    preferenceOff = false;
    return;
  }
  const forced = remoteUiPreferenceToStore();
  if (forced) {
    preferenceOff = true;
    try {
      await setSecureItem(REMOTE_UI_PREFERENCE_KEY, forced);
    } catch {
      preferenceOff = true;
    }
    return;
  }
  try {
    preferenceOff = remoteUiPreferenceOff(await getSecureItem(REMOTE_UI_PREFERENCE_KEY));
  } catch {
    preferenceOff = false;
  }
}

/** Persist the Settings toggle. `on` is the default for a paired install. */
export async function setRemoteUiPreference(on: boolean): Promise<void> {
  if (!REMOTE_UI_ENABLED) {
    preferenceOff = true;
    await setSecureItem(REMOTE_UI_PREFERENCE_KEY, 'off');
    if (pageIsRemoteUi(window.location.origin, getAddonBaseUrl())) {
      await loadBundledUi();
    }
    return;
  }
  preferenceOff = !on;
  await setSecureItem(REMOTE_UI_PREFERENCE_KEY, on ? 'on' : 'off');
  if (!on && pageIsRemoteUi(window.location.origin, getAddonBaseUrl())) {
    await loadBundledUi();
    return;
  }
  if (on) window.location.reload();
}

export type RemoteUiPhase = 'bundled' | 'checking' | 'opening' | 'fallback';

export function useRemoteUiGate(io: RemoteUiGateIO = defaultIO): {
  phase: RemoteUiPhase;
  reason: ProbeFailure | null;
  retry: () => void;
  useBundled: () => void;
  bypassed: boolean;
} {
  const [attempt, setAttempt] = useState(0);
  const [bypassed, setBypassed] = useState(bypassThisLaunch);
  const remoteUiEnabled = io.remoteUiEnabled ?? REMOTE_UI_ENABLED;
  const plan = planRemoteUi({
    native: io.isNative(),
    addonBase: io.addonBase(),
    preferenceOff: io.preferenceOff(),
    pageOrigin: io.pageOrigin(),
    bypassThisLaunch: bypassed,
    remoteUiEnabled,
  });
  const [phase, setPhase] = useState<RemoteUiPhase>(plan.action === 'probe' ? 'checking' : 'bundled');
  const [reason, setReason] = useState<ProbeFailure | null>(null);

  useEffect(() => {
    if (plan.action !== 'probe') {
      setPhase('bundled');
      if (
        pageIsRemoteUi(io.pageOrigin(), io.addonBase())
        && (plan.reason === 'insecure' || plan.reason === 'bridge')
      ) {
        void io.loadBundled();
      }
      return;
    }
    const base = plan.base;
    let cancelled = false;
    setPhase('checking');
    setReason(null);
    void (async () => {
      const failed = await io.consumeFailure();
      if (cancelled) return;
      if (failed) {
        setReason('unreachable');
        setPhase('fallback');
        return;
      }
      const result = await io.probe(base);
      if (cancelled) return;
      if (!result.ok) {
        setReason(result.reason);
        setPhase('fallback');
        return;
      }
      const url = resolveNavigationTarget({
        storedBase: base,
        displayMemberId: io.displayMemberId(),
        launchUrl: null,
        pageSearch: typeof window !== 'undefined' ? window.location.search : '',
      });
      if (!url) {
        setReason('incompatible');
        setPhase('fallback');
        return;
      }
      setPhase('opening');
      const opened = await io.open(url);
      if (cancelled) return;
      if (!opened) {
        setReason('incompatible');
        setPhase('fallback');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, bypassed, plan.action, plan.action === 'probe' ? plan.base : '', io]);

  return {
    phase,
    reason,
    bypassed,
    retry: () => setAttempt((n) => n + 1),
    useBundled: () => {
      bypassRemoteUiForThisLaunch();
      setBypassed(true);
    },
  };
}
