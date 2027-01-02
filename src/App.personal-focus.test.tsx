import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { RUNTIME_DEMO_FLAG } from './demo/mode';
import { HIDDEN_GESTURE_IDLE_MS, HIDDEN_GESTURE_LONG_PRESS_MS } from './display/hidden-gesture';
import { useNotifications } from './hooks/useNotifications';
import { resetLocalCalendarDayForTests } from './hooks/useLocalCalendarDay';

vi.mock('./hooks/useNotifications', () => ({
  useNotifications: vi.fn(),
}));

// This suite only exercises personal-focus / kiosk PIN flows. The real
// IntercomCall mounts a forever reconnect loop against /beacon-ws/intercom,
// and a late console.warn from a rejected dial races Vitest worker teardown.
vi.mock('./components/IntercomCall', () => ({
  IntercomCall: () => null,
}));

const ADA = {
  id: 'ada',
  name: 'Ada',
  avatar: 'A',
  color: '#22c55e',
  role: 'child' as const,
  calendar_entity: 'calendar.ada',
  hasPin: true,
};

function seedDashboard(extraSettings: Record<string, unknown> = {}) {
  localStorage.setItem(RUNTIME_DEMO_FLAG, '1');
  localStorage.setItem('beacon_family_members', JSON.stringify([ADA]));
  localStorage.setItem('beacon-settings', JSON.stringify({
    personalFocusEnabled: true,
    kioskMode: true,
    kioskRevealGesture: true,
    ...extraSettings,
  }));
}

function mockFetch() {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('verify-pin')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { pin?: string };
      const ok = body.pin === '2468';
      return new Response(JSON.stringify(ok ? { ok: true, memberId: 'ada' } : { ok: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('{}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

async function renderSharedDashboard() {
  render(<App />);
  return screen.findByRole('button', { name: /Open Ada's personal dashboard/i });
}

function applyStorageLockAfterMount(memberId: string) {
  // Another tab (or a later write) can set the device lock without updating
  // App's React focusMemberId, so the shared dashboard stays on screen.
  localStorage.setItem('beacon_display_member', memberId);
}

async function openPersonalFocusFromDashboard() {
  fireEvent.click(await screen.findByRole('button', { name: /Open Ada's personal dashboard/i }));
}

async function submitPin(pin: string, submitName: string) {
  fireEvent.change(screen.getByLabelText('PIN'), { target: { value: pin } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: submitName }));
  });
}

describe('App personal focus (#422)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockFetch();
    vi.mocked(useNotifications).mockClear();
  });

  afterEach(() => {
    // Unmount while fake timers (if any) are still installed so reconnect /
    // screensaver cleanup runs before we restore real timers.
    cleanup();
    resetLocalCalendarDayForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('asks for the family PIN when a saved Kid Display lock appears after the shared dashboard is showing', async () => {
    seedDashboard();
    await renderSharedDashboard();
    applyStorageLockAfterMount('ada');

    await openPersonalFocusFromDashboard();

    expect(screen.getByRole('dialog')).toHaveTextContent('family PIN');
    expect(screen.queryByRole('button', { name: 'Back to dashboard' })).not.toBeInTheDocument();
    expect(localStorage.getItem('beacon_display_member')).toBe('ada');
  });

  it('keeps the saved Kid Display assignment after a correct personal-focus PIN', async () => {
    seedDashboard();
    await renderSharedDashboard();
    applyStorageLockAfterMount('ada');
    await openPersonalFocusFromDashboard();

    await submitPin('2468', 'Exit');

    expect(await screen.findByRole('button', { name: 'Back to dashboard' })).toBeInTheDocument();
    expect(localStorage.getItem('beacon_display_member')).toBe('ada');
  });

  it('restores the kiosk corner when the personal-focus PIN prompt times out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    seedDashboard();
    await renderSharedDashboard();
    applyStorageLockAfterMount('ada');
    await openPersonalFocusFromDashboard();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hidden controls' })).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(HIDDEN_GESTURE_IDLE_MS);
    });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const hotZone = screen.getByRole('button', { name: 'Hidden controls' });
    fireEvent.pointerDown(hotZone, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    await act(async () => {
      vi.advanceTimersByTime(HIDDEN_GESTURE_LONG_PRESS_MS);
    });
    expect(screen.getByText('Enter a family PIN to show navigation.')).toBeInTheDocument();
  });

  it('restores the kiosk corner when a guest PIN is entered on the personal-focus unlock prompt', async () => {
    seedDashboard({ guestPin: '9876' });
    await renderSharedDashboard();
    applyStorageLockAfterMount('ada');
    await openPersonalFocusFromDashboard();

    await submitPin('9876', 'Continue');

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Guest');
    });
    expect(screen.queryByRole('button', { name: 'Back to dashboard' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hidden controls' })).toBeInTheDocument();
    expect(localStorage.getItem('beacon_display_member')).toBe('ada');
  });

  it('suppresses event notifications during a personal-focus session', async () => {
    seedDashboard({ kioskMode: false });
    await renderSharedDashboard();
    expect(vi.mocked(useNotifications).mock.calls.at(-1)?.[2]).toBe(true);

    await openPersonalFocusFromDashboard();

    expect(await screen.findByRole('button', { name: 'Back to dashboard' })).toBeInTheDocument();
    expect(vi.mocked(useNotifications).mock.calls.at(-1)?.[2]).toBe(false);
  });
});
