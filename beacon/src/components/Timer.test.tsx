import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveTimerChip } from './ActiveTimerChip';
import { Timer } from './Timer';
import { TIMERS_STORAGE_KEY } from '../timer/model';
import { playSoundOnce } from '../timer/sound';
import { TimerProvider } from '../timer/TimerProvider';

vi.mock('../timer/sound', async () => {
  const actual = await vi.importActual<typeof import('../timer/sound')>('../timer/sound');
  return {
    ...actual,
    playSoundOnce: vi.fn(() => null),
  };
});

const T0 = Date.parse('2026-06-01T12:00:00.000Z');

function Harness({ initial = 'timer' }: { initial?: 'timer' | 'other' }) {
  const [view, setView] = useState<'timer' | 'other'>(initial);
  return (
    <TimerProvider>
      <button type="button" onClick={() => setView('other')}>Show calendar</button>
      <button type="button" onClick={() => setView('timer')}>Show timer</button>
      {view === 'timer' ? <Timer /> : <div>Calendar view</div>}
      <ActiveTimerChip showRunning={view !== 'timer'} onOpen={() => setView('timer')} />
    </TimerProvider>
  );
}

function setLength(hours: string, minutes: string, seconds: string) {
  fireEvent.change(screen.getByLabelText('Hours'), { target: { value: hours } });
  fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: minutes } });
  fireEvent.change(screen.getByLabelText('Seconds'), { target: { value: seconds } });
}

function storedEndsAt(): number {
  const raw = localStorage.getItem(TIMERS_STORAGE_KEY);
  const parsed = JSON.parse(raw ?? '{}') as { timers?: { endsAt: number | null }[] };
  return parsed.timers?.[0]?.endsAt ?? NaN;
}

describe('Timer view', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    vi.mocked(playSoundOnce).mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('starts a custom length and rejects zero or invalid values', () => {
    render(<Harness />);

    setLength('0', '0', '0');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a length from 1 second to 24 hours');
    expect(screen.getByRole('button', { name: 'Start timer' })).toBeDisabled();

    setLength('0', 'abc', '0');
    expect(screen.getByRole('button', { name: 'Start timer' })).toBeDisabled();

    setLength('0', '-1', '30');
    expect(screen.getByRole('button', { name: 'Start timer' })).toBeDisabled();

    setLength('24', '0', '1');
    expect(screen.getByRole('button', { name: 'Start timer' })).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText('Timer name (optional)'), { target: { value: 'Pasta' } });
    setLength('0', '7', '0');
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));

    expect(screen.getByText('Pasta')).toBeInTheDocument();
    expect(screen.getByText('07:00')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Timer name (optional)')).toHaveValue('');
    expect(storedEndsAt()).toBe(T0 + 7 * 60_000);
  });

  it('keeps the six presets, including 1h', () => {
    render(<Harness />);
    for (const label of ['1m', '5m', '10m', '15m', '30m', '1h']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: '1h' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    expect(screen.getByText('1:00:00')).toBeInTheDocument();
  });

  it('adjusts a running timer by one minute', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    expect(screen.getByText('05:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add 1 minute' }));
    expect(screen.getByText('06:00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Subtract 1 minute' }));
    expect(screen.getByText('05:00')).toBeInTheDocument();
  });

  it('clamps −1m on a 30 second timer to one second', () => {
    render(<Harness />);
    setLength('0', '0', '30');
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    expect(screen.getByText('00:30')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Subtract 1 minute' }));
    expect(screen.getByText('00:01')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dismiss alarm' })).not.toBeInTheDocument();
  });

  it('keeps running when the Timer view unmounts and after a reload', async () => {
    const { unmount } = render(<Harness />);
    fireEvent.change(screen.getByPlaceholderText('Timer name (optional)'), { target: { value: 'Rice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    expect(screen.getByText('05:00')).toBeInTheDocument();
    const endsAt = storedEndsAt();
    expect(endsAt).toBe(T0 + 5 * 60_000);

    fireEvent.click(screen.getByRole('button', { name: 'Show calendar' }));
    expect(screen.getByText('Calendar view')).toBeInTheDocument();
    // Timer view unmounted: no name field / card countdown. Chip keeps the only 05:00.
    expect(screen.queryByPlaceholderText('Timer name (optional)')).not.toBeInTheDocument();
    expect(document.querySelector('.timer-card-time')).toBeNull();
    expect(screen.queryByText((_, el) => (
      el?.classList.contains('timer-card-time') === true && el.textContent === '05:00'
    ))).not.toBeInTheDocument();
    const chip = screen.getByRole('button', { name: /Open timers\. Rice 05:00/ });
    expect(chip).toBeInTheDocument();
    expect(chip.querySelector('.timer-chip-name')?.textContent).toBe('Rice');
    expect(chip.querySelector('.timer-chip-time')?.textContent).toBe('05:00');
    expect(screen.getAllByText('05:00')).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(screen.getByRole('button', { name: /Open timers\. Rice 04:58/ })).toBeInTheDocument();
    expect(storedEndsAt()).toBe(endsAt);

    unmount();
    vi.setSystemTime(T0 + 30_000);
    render(<Harness initial="other" />);

    expect(screen.getByRole('button', { name: /Open timers\. Rice 04:30/ })).toBeInTheDocument();
    expect(storedEndsAt()).toBe(endsAt);
    expect(playSoundOnce).not.toHaveBeenCalled();
  });

  it('names several running timers with which one ends next in the chip aria-label', () => {
    localStorage.setItem(TIMERS_STORAGE_KEY, JSON.stringify({
      version: 1,
      timers: [
        {
          id: 'a',
          name: 'Pasta',
          durationMs: 10 * 60_000,
          status: 'running',
          endsAt: T0 + 10 * 60_000,
          remainingMs: 10 * 60_000,
        },
        {
          id: 'b',
          name: 'Rice',
          durationMs: 5 * 60_000,
          status: 'running',
          endsAt: T0 + 5 * 60_000,
          remainingMs: 5 * 60_000,
        },
        {
          id: 'c',
          name: 'Eggs',
          durationMs: 8 * 60_000,
          status: 'running',
          endsAt: T0 + 8 * 60_000,
          remainingMs: 8 * 60_000,
        },
      ],
    }));

    render(<Harness initial="other" />);
    expect(screen.getByRole('button', {
      name: 'Open timers. 3 running, next ends in 05:00',
    })).toBeInTheDocument();
    expect(screen.getByText('3 timers')).toBeInTheDocument();
    expect(screen.getByText('05:00')).toBeInTheDocument();
  });

  it('rings on another view when the timer finishes and dismisses from that view', async () => {
    render(<Harness />);
    setLength('0', '0', '1');
    fireEvent.change(screen.getByPlaceholderText('Timer name (optional)'), { target: { value: 'Eggs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show calendar' }));
    expect(screen.queryByRole('button', { name: 'Dismiss alarm' })).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(playSoundOnce).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Eggs is done')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss alarm' }));

    expect(screen.queryByRole('button', { name: 'Dismiss alarm' })).not.toBeInTheDocument();
    expect(screen.queryByText('Eggs is done')).not.toBeInTheDocument();

    const callsAfterDismiss = vi.mocked(playSoundOnce).mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(vi.mocked(playSoundOnce).mock.calls.length).toBe(callsAfterDismiss);

    fireEvent.click(screen.getByRole('button', { name: 'Show timer' }));
    expect(screen.getByText('Eggs')).toBeInTheDocument();
    expect(screen.getByText('00:01')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
  });

  it('restores a finished timer from storage and rings even if Timer is not mounted', () => {
    localStorage.setItem(TIMERS_STORAGE_KEY, JSON.stringify({
      version: 1,
      timers: [{
        id: 'late',
        name: 'Cookies',
        durationMs: 60_000,
        status: 'running',
        endsAt: T0 - 5_000,
        remainingMs: 60_000,
      }],
    }));

    render(<Harness initial="other" />);

    expect(screen.getByText('Calendar view')).toBeInTheDocument();
    expect(screen.getByText('Cookies is done')).toBeInTheDocument();
    expect(playSoundOnce).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss alarm' }));
    expect(screen.queryByText('Cookies is done')).not.toBeInTheDocument();
  });

  it('ignores corrupted storage instead of crashing', () => {
    localStorage.setItem(TIMERS_STORAGE_KEY, '{not json');
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Start timer' })).toBeEnabled();
    expect(screen.queryByText('Timer 1')).not.toBeInTheDocument();
  });
});
