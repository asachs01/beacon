import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAddonBaseUrl } from '../api/addon-connection';
import { PairDeviceScreen } from './PairDeviceScreen';
import { getDeviceSessionToken, setDeviceSessionToken } from '../api/device-session';

describe('Pair this device screen', () => {
  afterEach(() => {
    setAddonBaseUrl(null);
    vi.unstubAllGlobals();
  });

  it('asks for a family PIN or pairing code and stores a native session token', async () => {
    setDeviceSessionToken(null);
    const onPaired = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, token: 'session-token', device: { id: '1', label: 'Kitchen tablet' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<PairDeviceScreen onPaired={onPaired} />);
    expect(screen.getByRole('heading', { name: 'Pair this device' })).toBeInTheDocument();
    expect(screen.getByText(/family PIN or the 6-digit pairing code/i)).toBeInTheDocument();
    expect(screen.getByText(/Where to find the pairing code/i)).toBeInTheDocument();
    expect(screen.getByText(/Settings → Add-ons → Beacon → Log/i)).toBeInTheDocument();
    expect(screen.getByText('docker logs beacon')).toBeInTheDocument();
    expect(screen.getByText(/Settings → Devices/i)).toBeInTheDocument();
    const docs = screen.getByRole('link', { name: 'Pairing help' });
    expect(docs).toHaveAttribute('href', 'https://beaconfamily.app/docs/getting-started/pairing/');

    await userEvent.type(screen.getByLabelText('Family PIN or pairing code'), '1234');
    await userEvent.type(screen.getByLabelText('Name for this device'), 'Kitchen tablet');
    await userEvent.click(screen.getByRole('button', { name: 'Pair this device' }));

    expect(fetchMock).toHaveBeenCalledWith('/beacon-auth/pair', expect.objectContaining({
      method: 'POST',
    }));
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body).toEqual({ secret: '1234', label: 'Kitchen tablet' });
    expect(onPaired).toHaveBeenCalled();
    expect(getDeviceSessionToken()).toBeNull();
  });

  it('shows a lockout message when pairing is rate limited', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ error: 'pairing_locked', retryAfter: 900 }),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<PairDeviceScreen onPaired={() => {}} />);
    await userEvent.type(screen.getByLabelText('Family PIN or pairing code'), '0000');
    await userEvent.click(screen.getByRole('button', { name: 'Pair this device' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many tries. Try again in 15 min.');
  });

  it('posts the pair request to the stored add-on origin', async () => {
    setAddonBaseUrl('http://homeassistant.local:3000');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, token: 'session-token' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<PairDeviceScreen onPaired={() => {}} />);
    await userEvent.type(screen.getByLabelText('Family PIN or pairing code'), '1234');
    await userEvent.click(screen.getByRole('button', { name: 'Pair this device' }));
    expect(fetchMock).toHaveBeenCalledWith(
      'http://homeassistant.local:3000/beacon-auth/pair',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('offers Try Demo when a reviewer has no server to pair with', async () => {
    const onTryDemo = vi.fn();
    render(<PairDeviceScreen onPaired={() => {}} onTryDemo={onTryDemo} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try Demo' }));
    expect(onTryDemo).toHaveBeenCalledOnce();
  });
});

