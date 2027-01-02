import { act, fireEvent, render, screen } from '@testing-library/react';
import { useCallback, useState, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { familyPinConfigured } from '../../display/hidden-gesture';
import { planPersonalFocusOpen } from '../../display/personal-focus';
import { setDeviceFocusMember } from '../../focus';
import type { DashboardCardContext } from '../../types/dashboard-cards';
import { HiddenCornerGesture, type HiddenCornerGestureHandle } from '../HiddenCornerGesture';
import { FamilyCalendarCard } from './FamilyCalendarCard';

const ada = {
  id: 'ada',
  name: 'Ada',
  avatar: 'A',
  color: '#111',
  role: 'child' as const,
  calendar_entity: 'calendar.ada',
  hasPin: true,
};

function context(partial: Partial<DashboardCardContext>): DashboardCardContext {
  return {
    now: new Date(),
    timeFormat: '12h',
    events: [],
    weather: null,
    members: [ada],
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

/**
 * Shared-dashboard harness: personal focus open uses the same planner as App,
 * including the PIN gate when a device Kid Display lock is still active.
 */
function SharedDashboardPersonalFocus({
  lockedFocusMemberId,
  members = [ada],
}: {
  lockedFocusMemberId: string | null;
  members?: ComponentProps<typeof HiddenCornerGesture>['members'];
}) {
  const [sessionFocusMemberId, setSessionFocusMemberId] = useState<string | null>(null);
  const [unlock, setUnlock] = useState<{ memberId: string; lockedMemberId: string } | null>(null);
  const attachUnlock = useCallback((handle: HiddenCornerGestureHandle | null) => {
    handle?.request();
  }, []);

  const onOpenPersonalFocus = (memberId: string) => {
    const plan = planPersonalFocusOpen({
      memberId,
      personalFocusEnabled: true,
      guestActive: false,
      lockedFocusMemberId,
      familyPinConfigured: familyPinConfigured(members),
    });
    if (plan.type === 'open-session') {
      setUnlock(null);
      setSessionFocusMemberId(plan.memberId);
      return;
    }
    if (plan.type === 'require-lock-pin') {
      setUnlock({ memberId: plan.memberId, lockedMemberId: plan.lockedMemberId });
    }
  };

  return (
    <div>
      <FamilyCalendarCard
        config={{}}
        context={context({
          members: members.map((member) => ({
            id: String((member as { id?: string }).id ?? 'ada'),
            name: ada.name,
            avatar: ada.avatar,
            color: ada.color,
            role: ada.role,
            calendar_entity: ada.calendar_entity,
            hasPin: true,
          })),
          personalFocusEnabled: true,
          onOpenPersonalFocus,
        })}
      />
      {sessionFocusMemberId ? (
        <div data-testid="session-focus">session:{sessionFocusMemberId}</div>
      ) : null}
      {unlock ? (
        <HiddenCornerGesture
          ref={attachUnlock}
          purpose="kid-display"
          memberName="Ada"
          corner="left"
          members={members}
          onDismiss={() => setUnlock(null)}
          onGrantedChange={(granted) => {
            if (!granted) return;
            setSessionFocusMemberId(unlock.memberId);
            setUnlock(null);
          }}
        />
      ) : null}
    </div>
  );
}

describe('FamilyCalendarCard personal focus lock gate (#422)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { pin?: string };
      const ok = body.pin === '2468';
      return new Response(JSON.stringify(ok ? { ok: true, memberId: 'ada' } : { ok: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
  });

  afterEach(() => {
    setDeviceFocusMember(null);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('asks for the family PIN when opening personal focus while that member\'s Kid Display lock is active', async () => {
    setDeviceFocusMember('ada');
    render(
      <SharedDashboardPersonalFocus
        lockedFocusMemberId="ada"
        members={[{ id: 'ada', hasPin: true }]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Open Ada's personal dashboard/i }));

    expect(screen.getByRole('dialog')).toHaveTextContent('family PIN');
    expect(screen.queryByTestId('session-focus')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '0000' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    });
    expect(screen.queryByTestId('session-focus')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '2468' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    });
    expect(screen.getByTestId('session-focus')).toHaveTextContent('session:ada');
  });

  it('opens personal focus without a PIN when no Kid Display lock is active', () => {
    render(
      <SharedDashboardPersonalFocus
        lockedFocusMemberId={null}
        members={[{ id: 'ada', hasPin: true }]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Open Ada's personal dashboard/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('session-focus')).toHaveTextContent('session:ada');
  });
});
