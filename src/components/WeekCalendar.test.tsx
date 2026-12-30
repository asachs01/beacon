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
