import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Chore, FamilyMember } from '../types/family';
import { ChoreCard } from './ChoreCard';

const member: FamilyMember = {
  id: 'ada',
  name: 'Ada',
  avatar: '👧',
  color: '#3b82f6',
  role: 'child',
};

const chore: Chore = {
  id: 'stella',
  name: 'Feed Stella',
  assigned_to: ['ada'],
  frequency: 'daily',
  max_completions: 2,
  value_cents: 50,
  icon: '🐕',
};

describe('ChoreCard max_completions', () => {
  it('shows 0/2, 1/2, and 2/2 progress and completes while under the cap', () => {
    const onComplete = vi.fn();
    const onUncomplete = vi.fn();
    const { rerender } = render(
      <ChoreCard
        chore={chore}
        member={member}
        isCompleted={false}
        periodCount={0}
        onComplete={onComplete}
        onUncomplete={onUncomplete}
      />,
    );
    expect(screen.getByText('0/2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Undo one completion/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Feed Stella' }));
    expect(onComplete).toHaveBeenCalledTimes(1);

    rerender(
      <ChoreCard
        chore={chore}
        member={member}
        isCompleted={false}
        periodCount={1}
        onComplete={onComplete}
        onUncomplete={onUncomplete}
      />,
    );
    expect(screen.getByText('1/2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Undo one completion of Feed Stella/i }));
    expect(onUncomplete).toHaveBeenCalledTimes(1);

    rerender(
      <ChoreCard
        chore={chore}
        member={member}
        isCompleted
        periodCount={2}
        onComplete={onComplete}
        onUncomplete={onUncomplete}
      />,
    );
    expect(screen.getByText('2/2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Undo one completion/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo Feed Stella' }));
    expect(onUncomplete).toHaveBeenCalledTimes(2);
  });
});
