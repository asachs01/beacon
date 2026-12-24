import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { DashboardView } from './DashboardView';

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

function renderDashboard(props: { advancedDashboard?: boolean; hideDashboardSidebar?: boolean }) {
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