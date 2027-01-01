import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DashboardCardContext } from '../../types/dashboard-cards';
import { FamilyCalendarCard } from './FamilyCalendarCard';

const members = [
  {
    id: 'ada',
    name: 'Ada',
    avatar: 'A',
    color: '#111',
    role: 'child' as const,
    calendar_entity: 'calendar.ada',
  },
];

function context(partial: Partial<DashboardCardContext>): DashboardCardContext {
  return {
    now: new Date(),
    timeFormat: '12h',
    events: [],
    weather: null,
    members,
    selectedMemberFilter: null,
    toggleMemberFilter: vi.fn(),
    byMember: new Map([['ada', []]]),
    other: [],
    selectedDate: new Date(),
    isViewingToday: true,
    goToPreviousDay: () => {},
    goToNextDay: () => {},
    goToToday: () => {},
    todayEvents: [],
    weekEvents: [],
    todaysMenu: { date: '2026-01-01', meals: [] },
    todoItems: [],
    filteredChores: [],
    completedChoreIds: new Set(),
    onToggleChore: () => {},
    guestActive: false,
    kidDisplay: false,
    homeSensorsEnabled: false,
    homeSensors: [],
    connected: false,
    grocyEnabled: false,
    ...partial,
  } as DashboardCardContext;
}

describe('FamilyCalendarCard personal focus (#422)', () => {
  it('opens personal focus from the member header when enabled', () => {
    const onOpenPersonalFocus = vi.fn();
    const toggleMemberFilter = vi.fn();
    render(
      <FamilyCalendarCard
        config={{}}
        context={context({
          personalFocusEnabled: true,
          onOpenPersonalFocus,
          toggleMemberFilter,
        })}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Open Ada's personal dashboard/i }));
    expect(onOpenPersonalFocus).toHaveBeenCalledWith('ada');
    expect(toggleMemberFilter).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Filter chores for Ada/i }));
    expect(toggleMemberFilter).toHaveBeenCalledWith('ada');
  });

  it('keeps chore filtering when personal focus is off', () => {
    const toggleMemberFilter = vi.fn();
    render(
      <FamilyCalendarCard
        config={{}}
        context={context({ personalFocusEnabled: false, toggleMemberFilter })}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Filter chores for Ada/i }));
    expect(toggleMemberFilter).toHaveBeenCalledWith('ada');
    expect(screen.queryByRole('button', { name: 'Filter' })).toBeNull();
  });
});
