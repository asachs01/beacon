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
    consumeFailure: vi.fn(async () => false),
    isNative: () => true,
    addonBase: () => 'http://homeassistant.local:3000',
    preferenceOff: () => false,
    pageOrigin: () => 'https://localhost',
    bypassThisLaunch: () => false,
    displayMemberId: () => 'ada',
    ...patch,
  };
}

describe('useRemoteUiGate', () => {
  it('opens the paired server and keeps the kid display id', async () => {
    resetRemoteUiGateForTests();
    const gate = io();
    const { result } = renderHook(() => useRemoteUiGate(gate));
    await waitFor(() => expect(result.current.phase).toBe('opening'));
    expect(gate.open).toHaveBeenCalledWith('http://homeassistant.local:3000/?display=ada');
  });

  it('falls back when the server cannot be reached, then stays bundled for this launch', async () => {
    resetRemoteUiGateForTests();
    const gate = io({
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

    setAddonBaseUrl('http://homeassistant.local:3000');
    const remote = io({ pageOrigin: () => 'http://homeassistant.local:3000', preferenceOff: () => false });
    const again = renderHook(() => useRemoteUiGate(remote));
    expect(again.result.current.phase).toBe('bundled');
    expect(remote.probe).not.toHaveBeenCalled();
    setAddonBaseUrl(null);
    setRemoteUiPreferenceFlag(false);
  });

  it('shows the fallback immediately when the native load already failed', async () => {
    resetRemoteUiGateForTests();
    const gate = io({ consumeFailure: vi.fn(async () => true) });
    const { result } = renderHook(() => useRemoteUiGate(gate));
    await waitFor(() => expect(result.current.phase).toBe('fallback'));
    expect(result.current.reason).toBe('unreachable');
    expect(gate.probe).not.toHaveBeenCalled();
  });
});
