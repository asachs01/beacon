import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { addDays, startOfDay } from 'date-fns';
import type { CalendarEvent } from '../../types';
import type { FamilyMember } from '../../types/family';
import type { BeaconSettings } from '../../hooks/useSettings';
import { FocusView } from './FocusView';

const settings = {
  timeFormat: '12h',
  weekStartsOn: 0,
  screenSaverEnabled: false,
  dimTimeout: 5,
  screenSaverTimeout: 10,
  currencySymbol: '$',
  sidebarPosition: 'left',
} as BeaconSettings;

const now = new Date(2026, 5, 17, 10, 30, 0);

function member(style?: 'younger' | 'older'): FamilyMember {
  return {
    id: 'kid-1',
    name: 'Sam',
    avatar: '🧒',
    color: '#22c55e',
    role: 'child',
    calendar_entity: 'cal-sam',
    additional_calendar_entities: ['cal-soccer'],
    kidDisplayStyle: style,
  };
}

function event(
  partial: Partial<CalendarEvent> & Pick<CalendarEvent, 'id' | 'title' | 'calendarId'>,
): CalendarEvent {
  return {
    start: new Date(2026, 5, 17, 16, 0).toISOString(),
    end: new Date(2026, 5, 17, 17, 30).toISOString(),
    allDay: false,
    calendarName: partial.calendarId,
    color: '#22c55e',
    ...partial,
  };
}

const events: CalendarEvent[] = [
  event({ id: 'soccer', title: 'Soccer practice', calendarId: 'cal-sam', calendarName: 'Sam' }),
  event({
    id: 'dentist',
    title: 'Dentist',
    calendarId: 'cal-alex',
    calendarName: 'Alex',
    start: new Date(2026, 5, 17, 13, 0).toISOString(),
    end: new Date(2026, 5, 17, 14, 0).toISOString(),
  }),
  event({
    id: 'game',
    title: 'Soccer game',
    calendarId: 'cal-soccer',
    calendarName: 'Soccer',
    start: new Date(2026, 5, 18, 10, 0).toISOString(),
    end: new Date(2026, 5, 18, 12, 0).toISOString(),
  }),
  event({
    id: 'hike',
    title: 'Park hike',
    calendarId: 'cal-family',
    calendarName: 'Family',
    start: addDays(startOfDay(now), 20).toISOString(),
    end: addDays(startOfDay(now), 20).toISOString(),
  }),
];

describe('older Kid Display calendar', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hides the calendar when the style is missing or younger', () => {
    localStorage.setItem('beacon_family_members', JSON.stringify([member()]));
    const { unmount } = render(
      <FocusView memberId="kid-1" settings={settings} events={events} onExit={() => {}} />,
    );
    expect(screen.queryByRole('region', { name: 'Calendar' })).not.toBeInTheDocument();
    unmount();

    localStorage.setItem('beacon_family_members', JSON.stringify([member('younger')]));
    render(<FocusView memberId="kid-1" settings={settings} events={events} onExit={() => {}} />);
    expect(screen.queryByRole('region', { name: 'Calendar' })).not.toBeInTheDocument();
    expect(screen.getByText('Sam')).toBeInTheDocument();
  });

  it('renders today and this week read-only, highlighting the kid’s events', () => {
    const RealDate = Date;
    class FixedDate extends RealDate {
      constructor(...args: ConstructorParameters<typeof Date>) {
        if (args.length === 0) super(now.getTime());
        else super(...args);
      }

      static now() {
        return now.getTime();
      }
    }
    vi.stubGlobal('Date', FixedDate);

    localStorage.setItem('beacon_family_members', JSON.stringify([member('older')]));
    render(<FocusView memberId="kid-1" settings={settings} events={events} onExit={() => {}} />);

    const calendar = screen.getByRole('region', { name: 'Calendar' });
    expect(calendar).toHaveAttribute('data-readonly', 'true');
    expect(calendar.querySelector('button, a, input, textarea, select, [draggable="true"]')).toBeNull();
    expect(within(calendar).getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(within(calendar).getByRole('heading', { name: 'This week' })).toBeInTheDocument();

    const agenda = calendar.querySelector('.focus-agenda') as HTMLElement;
    const soccer = within(agenda).getByText('Soccer practice');
    expect(soccer.closest('li')).toHaveClass('focus-agenda-item--own');
    expect(within(soccer.closest('li') as HTMLElement).getByText('Yours')).toBeInTheDocument();

    const dentist = within(agenda).getByText('Dentist');
    expect(dentist.closest('li')).not.toHaveClass('focus-agenda-item--own');
    expect(within(dentist.closest('li') as HTMLElement).queryByText('Yours')).not.toBeInTheDocument();

    expect(within(calendar).getByRole('listitem', { name: 'Soccer game, Yours' })).toHaveClass('focus-week-event--own');
    expect(within(calendar).queryByText('Park hike')).not.toBeInTheDocument();
    expect(within(calendar).getByRole('listitem', { current: 'date' })).toHaveClass('focus-week-day--today');

    fireEvent.click(soccer);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
