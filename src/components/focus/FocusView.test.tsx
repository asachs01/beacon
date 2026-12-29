import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { format } from 'date-fns';
import { FocusView } from './FocusView';
import type { BeaconSettings } from '../../hooks/useSettings';
import type { FamilyMember } from '../../types/family';
import { I18nContext, createI18n } from '../../i18n';
import { dateFnsLocaleFor } from '../../i18n/locales';

const settings = {
  timeFormat: '12h',
  screenSaverEnabled: false,
  dimTimeout: 5,
  screenSaverTimeout: 10,
  currencySymbol: '$',
  sidebarPosition: 'left',
} as BeaconSettings;

function member(pin?: string): FamilyMember {
  return {
    id: 'kid-1',
    name: 'Sam',
    avatar: '👦',
    color: '#3b82f6',
    role: 'child',
    pin,
  };
}

function seed(pin?: string) {
  localStorage.setItem('beacon_family_members', JSON.stringify([member(pin)]));
}

describe('FocusView exit', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { pin?: string };
      const ok = body.pin === '2468';
      return new Response(JSON.stringify({ ok }), { status: 200 });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('offers Open Settings and Exit Kid Display after unlock when no PIN is set', () => {
    seed();
    const onExit = vi.fn();
    const onOpenSettings = vi.fn();
    render(
      <FocusView
        memberId="kid-1"
        settings={settings}
        onExit={onExit}
        onOpenSettings={onOpenSettings}
      />,
    );
    const clock = screen.getByRole('button', { name: 'Clock' });
    for (let i = 0; i < 5; i += 1) fireEvent.click(clock);
    const menu = screen.getByRole('dialog');
    expect(menu).toHaveTextContent('Parent controls');
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exit Kid Display' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onExit).not.toHaveBeenCalled();
    expect(onOpenSettings).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    for (let i = 0; i < 5; i += 1) fireEvent.click(clock);
    fireEvent.click(screen.getByRole('button', { name: 'Exit Kid Display' }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onOpenSettings).not.toHaveBeenCalled();
  });

  it('opens Settings from the parent menu without leaving Kid Display', () => {
    seed();
    const onExit = vi.fn();
    const onOpenSettings = vi.fn();
    render(
      <FocusView
        memberId="kid-1"
        settings={settings}
        onExit={onExit}
        onOpenSettings={onOpenSettings}
      />,
    );
    const clock = screen.getByRole('button', { name: 'Clock' });
    for (let i = 0; i < 5; i += 1) fireEvent.click(clock);
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(onExit).not.toHaveBeenCalled();
    expect(screen.getByText('Sam')).toBeInTheDocument();
  });

  it('requires a family PIN before the parent menu can open Settings or leave Kid Display', async () => {
    vi.useFakeTimers();
    try {
      seed('2468');
      const onExit = vi.fn();
      const onOpenSettings = vi.fn();
      render(
        <FocusView
          memberId="kid-1"
          settings={settings}
          onExit={onExit}
          onOpenSettings={onOpenSettings}
        />,
      );
      const zone = screen.getByRole('button', { name: 'Hidden controls' });
      fireEvent.pointerDown(zone, { button: 0, clientX: 6, clientY: 6, pointerId: 1 });
      act(() => { vi.advanceTimersByTime(2000); });
      expect(onExit).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog')).toHaveTextContent('family PIN');
      expect(screen.queryByRole('button', { name: 'Open Settings' })).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '0000' } });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
      });
      expect(onExit).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'Open Settings' })).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '2468' } });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
      });
      expect(screen.getByRole('button', { name: 'Open Settings' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Exit Kid Display' })).toBeInTheDocument();
      expect(onExit).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Exit Kid Display' }));
      expect(onExit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

/** Saturday 12 December 2026, 09:15 local — morning greeting, Dutch weekday and month. */
const DUTCH_MORNING = new Date(2026, 11, 12, 9, 15, 0);

describe('FocusView date locale', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(DUTCH_MORNING);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders the Dutch greeting, weekday, and month for a fixed morning', () => {
    const locale = dateFnsLocaleFor('nl');
    const dateLabel = format(DUTCH_MORNING, 'EEEE, MMMM d', { locale });
    const timeLabel = format(DUTCH_MORNING, 'h:mm a', { locale });
    const weekday = format(DUTCH_MORNING, 'EEE', { locale });

    localStorage.setItem('beacon_family_members', JSON.stringify([{
      ...member(),
      kidDisplayStyle: 'older',
    }]));

    render(
      <I18nContext.Provider value={createI18n('nl')}>
        <FocusView memberId="kid-1" settings={settings} onExit={() => {}} />
      </I18nContext.Provider>,
    );

    expect(dateLabel).toMatch(/zaterdag/);
    expect(dateLabel).toMatch(/december/);
    expect(screen.getByText('Goedemorgen,')).toBeInTheDocument();
    const clock = screen.getByRole('button', { name: 'Klok' });
    expect(clock).toHaveTextContent(dateLabel);
    expect(clock).toHaveTextContent(timeLabel);
    expect(clock).not.toHaveTextContent('Saturday');
    expect(clock).not.toHaveTextContent('December');
    expect(screen.getByText(weekday)).toBeInTheDocument();
    expect(weekday.toLowerCase()).not.toBe('sat');
  });
});

describe('FocusView weather icons', () => {
  beforeEach(() => {
    localStorage.clear();
    seed();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(DUTCH_MORNING);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders distinct Lucide icons for shorts vs sun weather hints', () => {
    const baseWeather = {
      temperature: 82,
      temperatureUnit: '°F',
      condition: 'sunny',
      humidity: 1,
      windSpeed: 1,
      forecast: [],
    };

    const { rerender } = render(
      <FocusView
        memberId="kid-1"
        settings={settings}
        onExit={() => {}}
        weather={baseWeather}
      />,
    );
    const shortsCard = document.querySelector('.focus-weather--shorts');
    expect(shortsCard).toBeTruthy();
    expect(shortsCard!.querySelector('.lucide-thermometer-sun')).toBeTruthy();
    expect(shortsCard!.querySelector('.lucide-sun')).toBeNull();
    expect(screen.getByText('Shorts day!')).toBeInTheDocument();

    rerender(
      <FocusView
        memberId="kid-1"
        settings={settings}
        onExit={() => {}}
        weather={{ ...baseWeather, temperature: 68 }}
      />,
    );
    const sunCard = document.querySelector('.focus-weather--sun');
    expect(sunCard).toBeTruthy();
    expect(sunCard!.querySelector('.lucide-sun')).toBeTruthy();
    expect(sunCard!.querySelector('.lucide-thermometer-sun')).toBeNull();
    expect(screen.getByText('Sunny day!')).toBeInTheDocument();
  });
});
