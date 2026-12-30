import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { format } from 'date-fns';
import { WeekCalendar } from './WeekCalendar';
import { msUntilNextLocalMidnight } from '../utils/local-midnight';
import { resetLocalCalendarDayForTests } from '../hooks/useLocalCalendarDay';

vi.mock('../hooks/useWeatherForecast', () => ({
  useWeatherForecast: () => [],
}));

// Thursday, so Sunday- and Monday-start weeks differ.
const TODAY = new Date('2026-09-24T12:00:00');

function renderCalendar(weekStartsOn: 0 | 1, onVisibleWeekChange = vi.fn()) {
  const props = {
    events: [],
    hiddenCalendars: new Set<string>(),
    onEventClick: vi.fn(),
    onSlotClick: vi.fn(),
    onVisibleWeekChange,
  };
  const utils = render(<WeekCalendar {...props} weekStartsOn={weekStartsOn} />);
  return {
    ...utils,
    onVisibleWeekChange,
    rerenderWith: (next: 0 | 1) =>
      utils.rerender(<WeekCalendar {...props} weekStartsOn={next} />),
  };
}

function lastReportedDay(fn: ReturnType<typeof vi.fn>) {
  return format(fn.mock.calls.at(-1)![0] as Date, 'yyyy-MM-dd');
}

describe('WeekCalendar weekStartsOn', () => {
  beforeEach(() => {
    // jsdom has no matchMedia; WeekCalendar's useIsMobile needs one.
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders sentence-case weekday and all-day gutter labels', () => {
    render(
      <WeekCalendar
        events={[
          {
            id: 'all-day',
            title: 'School',
            start: '2026-09-24',
            end: '2026-09-25',
            allDay: true,
            calendarId: 'cal-1',
            calendarName: 'Sam',
            color: '#22c55e',
          },
        ]}
        hiddenCalendars={new Set()}
        onEventClick={vi.fn()}
        onSlotClick={vi.fn()}
        weekStartsOn={0}
      />,
    );

    const gutter = document.querySelector('.week-allday-label');
    expect(gutter?.textContent).toBe('All day');
    expect(gutter?.textContent).not.toBe('ALL DAY');

    const names = [...document.querySelectorAll('.week-header-day-name')].map((el) => el.textContent);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(name).not.toBe(name!.toUpperCase());
    }

    const ten = [...document.querySelectorAll('.week-time-label')]
      .map((el) => el.textContent)
      .find((text) => text?.includes('10'));
    expect(ten).toContain('\u00A0');
  });

  it('keeps multi-day all-day bars on the mobile 3-day slice', () => {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;

    render(
      <WeekCalendar
        events={[
          {
            id: 'school',
            title: 'School',
            start: '2026-09-21',
            end: '2026-09-26',
            allDay: true,
            calendarId: 'cal-1',
            calendarName: 'Sam',
            color: '#22c55e',
          },
        ]}
        hiddenCalendars={new Set()}
        onEventClick={vi.fn()}
        onSlotClick={vi.fn()}
        weekStartsOn={0}
      />,
    );

    expect(screen.getByTitle('School')).toBeInTheDocument();
    expect(document.querySelector('.week-allday-label')?.textContent).toBe('All day');
  });

  it('lines multi-day bars up with the All day gutter label (no empty row below)', () => {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;

    render(
      <WeekCalendar
        events={[
          {
            id: 'school',
            title: 'School',
            start: '2026-09-21',
            end: '2026-09-26',
            allDay: true,
            calendarId: 'cal-1',
            calendarName: 'Sam',
            color: '#22c55e',
          },
        ]}
        hiddenCalendars={new Set()}
        onEventClick={vi.fn()}
        onSlotClick={vi.fn()}
        weekStartsOn={0}
      />,
    );

    const label = document.querySelector('.week-allday-label');
    const multiday = document.querySelector('.week-allday-multiday-wrapper');
    expect(label).toBeTruthy();
    expect(multiday).toBeTruthy();
    // Label belongs beside the multi-day bars, not on a vacant single-day row below.
    expect(multiday!.contains(label!)).toBe(true);
    expect(document.querySelector('.week-allday-row')).toBeNull();
    expect(screen.getByTitle('School')).toBeInTheDocument();
  });

  it('keeps the All day label on the single-day row when there are no multi-day bars', () => {
    render(
      <WeekCalendar
        events={[
          {
            id: 'holiday',
            title: 'Holiday',
            start: '2026-09-24',
            end: '2026-09-25',
            allDay: true,
            calendarId: 'cal-1',
            calendarName: 'Family',
            color: '#14b8a6',
          },
        ]}
        hiddenCalendars={new Set()}
        onEventClick={vi.fn()}
        onSlotClick={vi.fn()}
        weekStartsOn={0}
      />,
    );

    const label = document.querySelector('.week-allday-label');
    const row = document.querySelector('.week-allday-row');
    expect(row).toBeTruthy();
    expect(row!.contains(label!)).toBe(true);
    expect(document.querySelector('.week-allday-multiday-wrapper')).toBeNull();
  });

  it('keeps a Z-suffixed evening event on the timed grid in America/New_York', () => {
    // 6–8 PM EST as Z (23:00Z–01:00Z) crosses the UTC date line. Prefix-based
    // classification pushed it into multi-day with span 0 and dropped it.
    const previousTz = process.env.TZ;
    process.env.TZ = 'America/New_York';
    // Thursday in EST so the suite week includes the event day.
    vi.setSystemTime(new Date('2026-01-15T12:00:00'));
    try {
      expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/New_York');
      render(
        <WeekCalendar
          events={[
            {
              id: 'pizza',
              title: 'Pizza night',
              start: '2026-01-15T23:00:00.000Z', // 6 PM EST
              end: '2026-01-16T01:00:00.000Z', // 8 PM EST
              allDay: false,
              calendarId: 'cal-1',
              calendarName: 'Family',
              color: '#14b8a6',
            },
          ]}
          hiddenCalendars={new Set()}
          onEventClick={vi.fn()}
          onSlotClick={vi.fn()}
          weekStartsOn={0}
        />,
      );

      expect(document.querySelector('.week-allday-multiday-wrapper')).toBeNull();
      expect(document.querySelector('[data-event-id="pizza"]')).toBeTruthy();
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
      vi.setSystemTime(TODAY);
    }
  });

  it('keeps a fixed-offset evening event on the timed grid when TZ is America/New_York', () => {
    const previousTz = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      render(
        <WeekCalendar
          events={[
            {
              id: 'dinner',
              title: 'Dinner',
              start: '2026-09-24T20:00:00-04:00',
              end: '2026-09-24T22:00:00-04:00',
              allDay: false,
              calendarId: 'cal-1',
              calendarName: 'Family',
              color: '#14b8a6',
            },
          ]}
          hiddenCalendars={new Set()}
          onEventClick={vi.fn()}
          onSlotClick={vi.fn()}
          weekStartsOn={0}
        />,
      );

      expect(document.querySelector('.week-allday-multiday-wrapper')).toBeNull();
      expect(document.querySelector('[data-event-id="dinner"]')).toBeTruthy();
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  });

  it('starts the week on Sunday when weekStartsOn is 0', () => {
    const { onVisibleWeekChange } = renderCalendar(0);
    expect(lastReportedDay(onVisibleWeekChange)).toBe('2026-09-20');
  });

  it('starts the week on Monday when weekStartsOn is 1', () => {
    const { onVisibleWeekChange } = renderCalendar(1);
    expect(lastReportedDay(onVisibleWeekChange)).toBe('2026-09-21');
  });

  it('reports the new week start when the setting changes while mounted', () => {
    const { onVisibleWeekChange, rerenderWith } = renderCalendar(0);
    expect(lastReportedDay(onVisibleWeekChange)).toBe('2026-09-20');

    rerenderWith(1);
    expect(lastReportedDay(onVisibleWeekChange)).toBe('2026-09-21');
  });
});

describe('WeekCalendar midnight rollover', () => {
  beforeEach(() => {
    resetLocalCalendarDayForTests();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
    vi.useFakeTimers();
    // Saturday night. Sunday-start week rolls at the coming midnight.
    vi.setSystemTime(new Date(2026, 8, 26, 23, 50, 0));
  });

  afterEach(() => {
    resetLocalCalendarDayForTests();
    vi.useRealTimers();
  });

  function renderCalendar(onVisibleWeekChange = vi.fn()) {
    const props = {
      events: [],
      hiddenCalendars: new Set<string>(),
      onEventClick: vi.fn(),
      onSlotClick: vi.fn(),
      onVisibleWeekChange,
    };
    const utils = render(<WeekCalendar {...props} weekStartsOn={0} />);
    return { ...utils, onVisibleWeekChange };
  }

  async function reachNextMidnight() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(msUntilNextLocalMidnight());
    });
  }

  it('moves the current week forward when today leaves it', async () => {
    const { onVisibleWeekChange } = renderCalendar();
    expect(lastReportedDay(onVisibleWeekChange)).toBe('2026-09-20');
    expect(screen.getByText('26').closest('.week-header-day')).toHaveClass('week-header-day--today');

    await reachNextMidnight();

    expect(lastReportedDay(onVisibleWeekChange)).toBe('2026-09-27');
    expect(screen.getByText('27').closest('.week-header-day')).toHaveClass('week-header-day--today');
  });

  it('keeps a week the user opened when midnight passes', async () => {
    const { onVisibleWeekChange } = renderCalendar();
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(lastReportedDay(onVisibleWeekChange)).toBe('2026-09-27');
    expect(document.querySelector('.week-header-day--today')).toBeNull();

    await reachNextMidnight();

    // That week is now the current week, but the grid must not slide to the one after it.
    expect(lastReportedDay(onVisibleWeekChange)).toBe('2026-09-27');
    expect(screen.getByText('27').closest('.week-header-day')).toHaveClass('week-header-day--today');
  });
});

const HOUR_HEIGHTS = [72, 64, 56, 52] as const;

describe.each(HOUR_HEIGHTS)('WeekCalendar layout at %ipx/hour', (hourHeight) => {
  beforeEach(() => {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
    document.documentElement.style.setProperty('--hour-height', `${hourHeight}px`);
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    // Noon on Thursday so the current-time line is visible (grid starts at 7).
    vi.setSystemTime(new Date('2026-09-24T12:00:00'));
  });

  afterEach(() => {
    document.documentElement.style.removeProperty('--hour-height');
    vi.useRealTimers();
  });

  it('positions a 1–2 PM event using the live hour height', () => {
    render(
      <WeekCalendar
        events={[
          {
            id: 'tutoring',
            title: 'Math tutoring',
            start: '2026-09-24T13:00:00',
            end: '2026-09-24T14:00:00',
            allDay: false,
            calendarId: 'cal-1',
            calendarName: 'Sam',
            color: '#22c55e',
          },
        ]}
        hiddenCalendars={new Set()}
        onEventClick={vi.fn()}
        onSlotClick={vi.fn()}
        weekStartsOn={0}
      />,
    );

    const block = document.querySelector('[data-event-id="tutoring"]') as HTMLElement;
    expect(block).toBeTruthy();
    // 1 PM is 6 hours below the 7 AM grid start.
    expect(block.style.top).toBe(`${6 * hourHeight}px`);
    expect(block.style.height).toBe(`${hourHeight}px`);
  });

  it('aligns the current-time line with noon', () => {
    render(
      <WeekCalendar
        events={[]}
        hiddenCalendars={new Set()}
        onEventClick={vi.fn()}
        onSlotClick={vi.fn()}
        weekStartsOn={0}
      />,
    );

    const line = document.querySelector('.current-time-line') as HTMLElement;
    expect(line).toBeTruthy();
    // Noon is 5 hours below the 7 AM grid start.
    expect(line.style.top).toBe(`${5 * hourHeight}px`);
  });
});

describe('WeekCalendar hour-height resize', () => {
  beforeEach(() => {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
    document.documentElement.style.setProperty('--hour-height', '72px');
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-09-24T12:00:00'));
  });

  afterEach(() => {
    document.documentElement.style.removeProperty('--hour-height');
    vi.useRealTimers();
  });

  it('repositions events and the current-time line when --hour-height changes', () => {
    render(
      <WeekCalendar
        events={[
          {
            id: 'tutoring',
            title: 'Math tutoring',
            start: '2026-09-24T13:00:00',
            end: '2026-09-24T14:00:00',
            allDay: false,
            calendarId: 'cal-1',
            calendarName: 'Sam',
            color: '#22c55e',
          },
        ]}
        hiddenCalendars={new Set()}
        onEventClick={vi.fn()}
        onSlotClick={vi.fn()}
        weekStartsOn={0}
      />,
    );

    const block = () => document.querySelector('[data-event-id="tutoring"]') as HTMLElement;
    const line = () => document.querySelector('.current-time-line') as HTMLElement;

    expect(block().style.top).toBe('432px');
    expect(line().style.top).toBe('360px');

    act(() => {
      document.documentElement.style.setProperty('--hour-height', '52px');
      window.dispatchEvent(new Event('resize'));
    });

    expect(block().style.top).toBe(`${6 * 52}px`);
    expect(block().style.height).toBe('52px');
    expect(line().style.top).toBe(`${5 * 52}px`);
  });
});
