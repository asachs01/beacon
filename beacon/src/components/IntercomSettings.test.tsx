import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { IntercomSettings } from './IntercomSettings';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const CLOSED = { allowPopIn: false, cameraEnabled: false, kid: false };

function json(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe('Pop In and Call settings', () => {
  it('loads each screen from the add-on and saves Allow Pop In and the kid role there', async () => {
    const user = userEvent.setup();
    const saved: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/beacon-auth/devices')) {
        return json({
          devices: [
            { id: A, label: 'Kitchen', kind: 'device', current: true },
            { id: B, label: 'Kids room', kind: 'device', current: false },
            { id: 't'.repeat(32), label: 'Automation', kind: 'token', current: false },
          ],
        });
      }
      if (url.includes('/beacon-api/intercom/settings')) {
        const body = JSON.parse(String(init?.body));
        saved.push(body);
        return json({
          ok: true,
          deviceId: body.deviceId,
          screen: { ...CLOSED, ...body },
        });
      }
      if (url.includes(`deviceId=${B}`)) {
        return json({ deviceId: B, screen: CLOSED, canEditOthers: true });
      }
      return json({ deviceId: A, screen: CLOSED, canEditOthers: true });
    }));

    render(<IntercomSettings />);
    const allow = await screen.findAllByRole('checkbox', { name: 'Allow Pop In' });
    expect(allow[0]).not.toBeChecked();
    expect(screen.getAllByRole('checkbox', { name: 'Camera' })[0]).not.toBeChecked();
    expect(screen.getByText('Kids room')).toBeInTheDocument();
    expect(screen.queryByText('Automation')).not.toBeInTheDocument();

    expect(allow[1]).toBeDisabled();
    expect(screen.getAllByRole('checkbox', { name: 'Camera' })[1]).toBeDisabled();
    expect(screen.getAllByText(/Only that screen can turn this on/).length).toBeGreaterThan(0);

    await user.click(allow[0]);
    expect(saved[0]).toEqual({ deviceId: A, allowPopIn: true });

    const kidToggles = screen.getAllByRole('checkbox', { name: 'Kid screen' });
    expect(kidToggles).toHaveLength(1);
    await user.click(kidToggles[0]);
    expect(saved[1]).toEqual({ deviceId: B, kid: true });
    expect(saved[1]).not.toHaveProperty('allowPopIn');

    const showCall = screen.getAllByRole('checkbox', { name: 'Show Call button' });
    expect(showCall).toHaveLength(2);
    expect(showCall[0]).toBeChecked();
    expect(showCall[1]).toBeChecked();
    expect(showCall[1]).toBeEnabled();
    await user.click(showCall[0]);
    expect(saved[2]).toEqual({ deviceId: A, showCallButton: false });
  });

  it('does not offer another screen to a kid screen', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/beacon-auth/devices')) {
        return json({
          devices: [
            { id: A, label: 'Kids room', kind: 'device', current: true },
            { id: B, label: 'Kitchen', kind: 'device', current: false },
          ],
        });
      }
      return json({
        deviceId: A,
        screen: { allowPopIn: false, cameraEnabled: false, kid: true },
        canEditOthers: false,
      });
    }));

    render(<IntercomSettings />);
    expect(await screen.findByText(/cannot start a Pop In/)).toBeInTheDocument();
    expect(screen.queryByText('Kitchen')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Kid screen' })).not.toBeInTheDocument();
    const calls = (fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((call) => String(call[0]));
    expect(calls.some((url) => url.includes(`deviceId=${B}`))).toBe(false);
  });

  it('lets this screen turn another screen’s Allow Pop In and camera off, and not on', async () => {
    const user = userEvent.setup();
    const saved: unknown[] = [];
    const open = { allowPopIn: true, cameraEnabled: true, kid: false };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/beacon-auth/devices')) {
        return json({
          devices: [
            { id: A, label: 'Kitchen', kind: 'device', current: true },
            { id: B, label: 'Den', kind: 'device', current: false },
          ],
        });
      }
      if (url.includes('/beacon-api/intercom/settings')) {
        const body = JSON.parse(String(init?.body));
        saved.push(body);
        return json({
          ok: true,
          deviceId: body.deviceId,
          screen: { ...open, ...body },
        });
      }
      if (url.includes(`deviceId=${B}`)) {
        return json({ deviceId: B, screen: open, canEditOthers: true });
      }
      return json({ deviceId: A, screen: CLOSED, canEditOthers: true });
    }));

    render(<IntercomSettings />);
    const allow = await screen.findAllByRole('checkbox', { name: 'Allow Pop In' });
    const camera = screen.getAllByRole('checkbox', { name: 'Camera' });
    expect(allow[0]).toBeEnabled();
    expect(allow[1]).toBeEnabled();
    expect(allow[1]).toBeChecked();
    expect(camera[1]).toBeChecked();
    await user.click(allow[1]);
    await user.click(camera[1]);
    expect(saved).toEqual([
      { deviceId: B, allowPopIn: false },
      { deviceId: B, cameraEnabled: false },
    ]);
  });

  it('shows the camera on by default and lets this screen turn it off and back on', async () => {
    const user = userEvent.setup();
    const saved: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/beacon-auth/devices')) {
        return json({
          devices: [{ id: A, label: 'Kitchen', kind: 'device', current: true }],
        });
      }
      if (url.includes('/beacon-api/intercom/settings')) {
        const body = JSON.parse(String(init?.body));
        saved.push(body);
        return json({
          ok: true,
          deviceId: A,
          screen: { allowPopIn: false, cameraEnabled: body.cameraEnabled !== false, kid: false },
        });
      }
      return json({
        deviceId: A,
        screen: { allowPopIn: false, kid: false },
        canEditOthers: false,
      });
    }));

    render(<IntercomSettings />);
    const camera = await screen.findByRole('checkbox', { name: 'Camera' });
    expect(camera).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Allow Pop In' })).not.toBeChecked();
    await user.click(camera);
    expect(saved[0]).toEqual({ deviceId: A, cameraEnabled: false });
    expect(camera).not.toBeChecked();
    await user.click(camera);
    expect(saved[1]).toEqual({ deviceId: A, cameraEnabled: true });
    expect(camera).toBeChecked();
  });
});
