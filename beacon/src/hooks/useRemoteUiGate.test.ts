import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { setAddonBaseUrl } from '../api/addon-connection';
import {
  resetRemoteUiGateForTests,
  setRemoteUiPreferenceFlag,
  useRemoteUiGate,
  type RemoteUiGateIO,
} from './useRemoteUiGate';

function io(patch: Partial<RemoteUiGateIO> = {}): RemoteUiGateIO {
  return {
    probe: vi.fn(async () => ({ ok: true as const, bridge: 1 })),
    open: vi.fn(async () => true),
    loadBundled: vi.fn(async () => true),
    consumeFailure: vi.fn(async () => false),
    isNative: () => true,
    addonBase: () => 'https://homeassistant.local:3443',
    preferenceOff: () => false,
    pageOrigin: () => 'https://localhost',
    bypassThisLaunch: () => false,
    displayMemberId: () => 'ada',
    ...patch,
  };
}

describe('useRemoteUiGate', () => {
  it('does not navigate when the preference is on and the pairing is https', async () => {
    resetRemoteUiGateForTests();
    setRemoteUiPreferenceFlag(false);
    const gate = io({ preferenceOff: () => false });
    const { result } = renderHook(() => useRemoteUiGate(gate));
    expect(result.current.phase).toBe('bundled');
    expect(gate.probe).not.toHaveBeenCalled();
    expect(gate.open).not.toHaveBeenCalled();
    expect(gate.loadBundled).not.toHaveBeenCalled();
  });

  it('returns to the built-in UI when the page is already the paired https origin', async () => {
    resetRemoteUiGateForTests();
    const gate = io({ pageOrigin: () => 'https://homeassistant.local:3443' });
    const { result } = renderHook(() => useRemoteUiGate(gate));
    expect(result.current.phase).toBe('bundled');
    await waitFor(() => expect(gate.loadBundled).toHaveBeenCalledOnce());
    expect(gate.probe).not.toHaveBeenCalled();
    expect(gate.open).not.toHaveBeenCalled();
  });

  it('opens the paired server and keeps the kid display id when remote UI is enabled', async () => {
    resetRemoteUiGateForTests();
    const gate = io({ remoteUiEnabled: true });
    const { result } = renderHook(() => useRemoteUiGate(gate));
    await waitFor(() => expect(result.current.phase).toBe('opening'));
    expect(gate.open).toHaveBeenCalledWith('https://homeassistant.local:3443/?display=ada');
    expect(gate.loadBundled).not.toHaveBeenCalled();
  });

  it('stays on the built-in UI for an http pairing and does not probe', async () => {
    resetRemoteUiGateForTests();
    const gate = io({ addonBase: () => 'http://192.168.1.20:3000' });
    const { result } = renderHook(() => useRemoteUiGate(gate));
    expect(result.current.phase).toBe('bundled');
    expect(gate.probe).not.toHaveBeenCalled();
    expect(gate.open).not.toHaveBeenCalled();
    expect(gate.loadBundled).not.toHaveBeenCalled();
  });

  it('leaves an http server page and returns to the built-in UI', async () => {
    resetRemoteUiGateForTests();
    const gate = io({
      addonBase: () => 'http://192.168.1.20:3000',
      pageOrigin: () => 'http://192.168.1.20:3000',
    });
    const { result } = renderHook(() => useRemoteUiGate(gate));
    expect(result.current.phase).toBe('bundled');
    await waitFor(() => expect(gate.loadBundled).toHaveBeenCalledOnce());
    expect(gate.probe).not.toHaveBeenCalled();
    expect(gate.open).not.toHaveBeenCalled();
  });

  it('falls back when the server cannot be reached, then stays bundled for this launch', async () => {
    resetRemoteUiGateForTests();
    const gate = io({
      remoteUiEnabled: true,
      probe: vi.fn(async () => ({ ok: false as const, reason: 'timeout' as const })),
    });
    const { result } = renderHook(() => useRemoteUiGate(gate));
    await waitFor(() => expect(result.current.phase).toBe('fallback'));
    expect(result.current.reason).toBe('timeout');
    result.current.useBundled();
    await waitFor(() => expect(result.current.phase).toBe('bundled'));
    expect(gate.open).not.toHaveBeenCalled();
  });

  it('does not probe when the preference is off or the page is already the server', async () => {
    resetRemoteUiGateForTests();
    setRemoteUiPreferenceFlag(true);
    const off = io({ preferenceOff: () => true });
    const { result } = renderHook(() => useRemoteUiGate(off));
    expect(result.current.phase).toBe('bundled');
    expect(off.probe).not.toHaveBeenCalled();

    setAddonBaseUrl('https://homeassistant.local:3443');
    const remote = io({
      remoteUiEnabled: true,
      pageOrigin: () => 'https://homeassistant.local:3443',
      preferenceOff: () => false,
    });
    const again = renderHook(() => useRemoteUiGate(remote));
    expect(again.result.current.phase).toBe('bundled');
    expect(remote.probe).not.toHaveBeenCalled();
    expect(remote.open).not.toHaveBeenCalled();
    setAddonBaseUrl(null);
    setRemoteUiPreferenceFlag(false);
  });

  it('shows the fallback immediately when the native load already failed', async () => {
    resetRemoteUiGateForTests();
    const gate = io({ remoteUiEnabled: true, consumeFailure: vi.fn(async () => true) });
    const { result } = renderHook(() => useRemoteUiGate(gate));
    await waitFor(() => expect(result.current.phase).toBe('fallback'));
    expect(result.current.reason).toBe('unreachable');
    expect(gate.probe).not.toHaveBeenCalled();
  });
});
