import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyFamilyPin } from '../api/verify-pin';
import { DashboardView } from './DashboardView';

vi.mock('../api/verify-pin', () => ({
  verifyFamilyPin: vi.fn(),
}));

const mockVerify = vi.mocked(verifyFamilyPin);

// DashboardGridStack (advanced dashboard) watches its cells with a
// ResizeObserver, which jsdom does not implement. A no-op stub is enough:
// these tests only assert which regions render.
beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function renderDashboard(props: {
  advancedDashboard?: boolean;
  hideDashboardSidebar?: boolean;
  dashboardEditAccess?: 'open' | 'pin' | 'hidden';
  guestActive?: boolean;
  members?: Array<{
    id: string;
    name: string;
    color: string;
    avatar: string;
    role: 'parent' | 'child';
    hasPin?: boolean;
    pin?: string | null;
  }>;
} = {}) {
  return render(
    <DashboardView
      events={[]}
      weather={null}
      chores={[]}
      completedChoreIds={new Set<string>()}
      onToggleChore={() => {}}
      timeFormat="12h"
      selectedDate={new Date()}
      onSelectedDateChange={() => {}}
      {...props}
    />,
  );
}

describe('DashboardView → Settings: Hide Sidebar', () => {
  it('keeps the menu and tasks sidebar when the setting is off', () => {
    const { container } = renderDashboard({});

    expect(container.querySelector('.dash-sidebar')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Menu' })).toBeInTheDocument();
  });

  it('drops the sidebar and its grid track when the setting is on', () => {
    const { container } = renderDashboard({ hideDashboardSidebar: true });

    expect(container.querySelector('.dash-sidebar')).toBeNull();
    expect(container.querySelector('.dashboard--no-sidebar')).not.toBeNull();
    expect(screen.queryByRole('heading', { name: 'Menu' })).toBeNull();
  });

  it('drops the sidebar in the advanced dashboard as well', () => {
    const { container } = renderDashboard({
      advancedDashboard: true,
      hideDashboardSidebar: true,
    });

    expect(container.querySelector('.dash-sidebar')).toBeNull();
    expect(container.querySelector('.dashboard--no-sidebar')).not.toBeNull();
  });

  it('drops the classic sidebar column when the setting is on', () => {
    const { container } = render(
      <DashboardView
        events={[]}
        weather={null}
        chores={[]}
        completedChoreIds={new Set<string>()}
        onToggleChore={() => {}}
        timeFormat="12h"
        selectedDate={new Date()}
        onSelectedDateChange={() => {}}
        layout="classic"
        hideDashboardSidebar
      />,
    );

    expect(container.querySelector('.dash-classic-sidebar')).toBeNull();
    expect(container.querySelector('.dashboard--no-sidebar')).not.toBeNull();
  });
});

describe('DashboardView → Edit Dashboard access (#385)', () => {
  beforeEach(() => {
    mockVerify.mockReset();
  });

  it('shows the Edit Dashboard button by default on the advanced dashboard', () => {
    renderDashboard({ advancedDashboard: true });
    expect(screen.getByRole('button', { name: /Edit Dashboard/i })).toBeInTheDocument();
  });

  it('hides the Edit Dashboard button when access is hidden', () => {
    renderDashboard({ advancedDashboard: true, dashboardEditAccess: 'hidden' });
    expect(screen.queryByRole('button', { name: /Edit Dashboard/i })).toBeNull();
  });

  it('hides the Edit Dashboard button in guest mode even when access is open', () => {
    renderDashboard({ advancedDashboard: true, dashboardEditAccess: 'open', guestActive: true });
    expect(screen.queryByRole('button', { name: /Edit Dashboard/i })).toBeNull();
  });

  it('asks for a family PIN before entering edit mode when access is pin', async () => {
    mockVerify.mockResolvedValue({ status: 'accepted', memberId: 'ada' });
    renderDashboard({
      advancedDashboard: true,
      dashboardEditAccess: 'pin',
      members: [{ id: 'ada', name: 'Ada', color: '#000', avatar: 'A', role: 'parent', hasPin: true }],
    });

    fireEvent.click(screen.getByRole('button', { name: /Edit Dashboard/i }));
    expect(screen.getByRole('dialog', { name: 'Enter PIN' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();

    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument());
    expect(mockVerify).toHaveBeenCalledWith('1234');
  });

  it.each([
    [900, 'Too many tries. Try again in 15 min.'],
    [60, 'Too many tries. Try again in 1 min.'],
    [59, 'Too many incorrect attempts. Try again in a moment.'],
    [undefined, 'Too many incorrect attempts. Try again in a moment.'],
  ])('stays out of edit mode when PIN attempts are throttled for %s seconds (#454)', async (retryAfter, message) => {
    mockVerify.mockResolvedValue({ status: 'locked', retryAfter });
    renderDashboard({
      advancedDashboard: true,
      dashboardEditAccess: 'pin',
      members: [{ id: 'ada', name: 'Ada', color: '#000', avatar: 'A', role: 'parent', hasPin: true }],
    });

    fireEvent.click(screen.getByRole('button', { name: /Edit Dashboard/i }));
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(screen.getByLabelText('PIN')).toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Enter PIN' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('enters edit mode without a PIN prompt when pin mode has no family PIN configured', () => {
    renderDashboard({
      advancedDashboard: true,
      dashboardEditAccess: 'pin',
      members: [{ id: 'ada', name: 'Ada', color: '#000', avatar: 'A', role: 'parent' }],
    });

    fireEvent.click(screen.getByRole('button', { name: /Edit Dashboard/i }));
    expect(screen.queryByRole('dialog', { name: 'Enter PIN' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(mockVerify).not.toHaveBeenCalled();
  });
});
