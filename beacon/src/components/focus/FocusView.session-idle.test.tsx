import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BeaconSettings } from '../../hooks/useSettings';
import { FocusView } from './FocusView';

const settings = {
  timeFormat: '12h',
  screenSaverEnabled: false,
  dimTimeout: 5,
  screenSaverTimeout: 10,
  currencySymbol: '$',
  sidebarPosition: 'left',
  personalFocusIdleMinutes: 1,
} as BeaconSettings;

function seed() {
  localStorage.setItem('beacon_family_members', JSON.stringify([{
    id: 'kid-1',
    name: 'Sam',
    avatar: '👦',
    color: '#3b82f6',
    role: 'child',
  }]));
}

describe('FocusView personal-focus idle timer', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 14, 45, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not treat touch-derived mouse moves as session activity', async () => {
    seed();
    const onExit = vi.fn();
    render(
      <FocusView
        memberId="kid-1"
        settings={settings}
        onExit={onExit}
        variant="session"
      />,
    );
    expect(screen.getByText('Sam')).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    const synthetic = new MouseEvent('mousemove', { bubbles: true });
    Object.defineProperty(synthetic, 'sourceCapabilities', {
      value: { firesTouchEvents: true },
    });
    window.dispatchEvent(synthetic);
    await act(async () => {
      vi.advanceTimersByTime(35_000);
    });

    expect(onExit).toHaveBeenCalled();
  });

  it('resets the session idle timer on a real mouse move', async () => {
    seed();
    const onExit = vi.fn();
    render(
      <FocusView
        memberId="kid-1"
        settings={settings}
        onExit={onExit}
        variant="session"
      />,
    );

    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    fireEvent.mouseMove(window);
    await act(async () => {
      vi.advanceTimersByTime(35_000);
    });

    expect(onExit).not.toHaveBeenCalled();
  });
});
