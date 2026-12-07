import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAddonBaseUrl } from '../api/addon-connection';
import { PAIRING_REQUIRED_EVENT } from '../api/device-session';
import { useDevicePairing } from './useDevicePairing';

describe('useDevicePairing', () => {
  afterEach(() => {
    setAddonBaseUrl(null);
    vi.unstubAllGlobals();
  });

  it('asks the stored add-on whether this device is paired', async () => {
    setAddonBaseUrl('http://homeassistant.local:3000');
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({ paired: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useDevicePairing(true));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(fetchMock).toHaveBeenCalledWith(
      'http://homeassistant.local:3000/beacon-auth/session',
      { cache: 'no-store' },
    );
  });

  it('stays on pairing when the stored add-on cannot be reached', async () => {
    setAddonBaseUrl('http://homeassistant.local:3000');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
    const { result } = renderHook(() => useDevicePairing(true));
    await waitFor(() => expect(result.current.status).toBe('required'));
  });

  it('returns to pairing when a revoked session is reported', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({ paired: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useDevicePairing(true));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    window.dispatchEvent(new CustomEvent(PAIRING_REQUIRED_EVENT));
    await waitFor(() => expect(result.current.status).toBe('required'));
  });
});
