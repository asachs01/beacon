import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ChoreCard } from './ChoreCard';
import { TaskChecklist } from './TaskChecklist';
import type { Chore, FamilyMember } from '../types/family';

const member: FamilyMember = {
  id: 'ada',
  name: 'Ada',
  avatar: '👧',
  color: '#3b82f6',
  role: 'child',
};

const chore: Chore = {
  id: 'dishes',
  name: 'Dishes',
  assigned_to: ['ada'],
  frequency: 'daily',
  value_cents: 100,
};

describe('Checked off by Guest', () => {
  it('shows the label on a completed chore and on a listed completion', () => {
    render(
      <ChoreCard
        chore={chore}
        member={member}
        isCompleted
        checkedOffByGuest
        onComplete={() => {}}
        onUncomplete={() => {}}
      />,
    );
    expect(screen.getByText('Checked off by Guest')).toBeInTheDocument();

    const open: Chore = { ...chore, id: 'trash', name: 'Trash' };
    render(
      <TaskChecklist
        chores={[chore, open]}
        completedIds={new Set(['dishes'])}
        guestCheckedIds={new Set(['dishes'])}
        onToggle={() => {}}
      />,
    );
    expect(screen.getAllByText('Checked off by Guest')).toHaveLength(2);
  });

  it('omits the label when the completion was not by a guest', () => {
    render(
      <ChoreCard
        chore={chore}
        member={member}
        isCompleted
        onComplete={() => {}}
        onUncomplete={() => {}}
      />,
    );
    expect(screen.queryByText('Checked off by Guest')).toBeNull();
  });

  it('shows a Weekly badge and day-limited Daily badge on chore cards', () => {
    const weekly: Chore = { ...chore, id: 'lawn', name: 'Mow lawn', frequency: 'weekly' };
    const { rerender } = render(
      <ChoreCard
        chore={weekly}
        member={member}
        isCompleted={false}
        onComplete={() => {}}
        onUncomplete={() => {}}
      />,
    );
    expect(screen.getByText('Weekly')).toBeInTheDocument();
    expect(screen.queryByText('Daily')).toBeNull();

    const dayLimited: Chore = {
      ...chore,
      id: 'trash',
      name: 'Trash',
      frequency: 'daily',
      daysOfWeek: [1, 3],
    };
    rerender(
      <ChoreCard
        chore={dayLimited}
        member={member}
        isCompleted={false}
        onComplete={() => {}}
        onUncomplete={() => {}}
      />,
    );
    expect(screen.getByText('Daily')).toBeInTheDocument();
    expect(screen.getByText('Mon, Wed')).toBeInTheDocument();
  });

  it('hides the frequency badge for plain daily chores', () => {
    render(
      <ChoreCard
        chore={chore}
        member={member}
        isCompleted={false}
        onComplete={() => {}}
        onUncomplete={() => {}}
      />,
    );
    expect(screen.queryByText('Daily')).toBeNull();
    expect(screen.queryByText('Weekly')).toBeNull();
  });
});
