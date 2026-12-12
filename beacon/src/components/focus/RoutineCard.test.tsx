import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Routine } from '../../types/family';
import { RoutineCard } from './RoutineCard';

const routine: Routine = {
  id: 'morning',
  name: 'Morning routine',
  member_id: 'sam',
  time_of_day: 'morning',
  tasks: [
    { id: 'brush', name: 'Brush teeth', order: 0 },
    { id: 'dress', name: 'Get dressed', order: 1 },
  ],
};

function Harness({ interactive = true }: { interactive?: boolean }) {
  const [done, setDone] = useState<string[]>([]);
  return (
    <RoutineCard
      routine={routine}
      label={interactive ? '' : 'Tonight'}
      interactive={interactive}
      isTaskCompleted={(taskId) => done.includes(taskId)}
      onToggleTask={(taskId) => {
        setDone((current) => (
          current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId]
        ));
      }}
    />
  );
}

describe('RoutineCard big buttons', () => {
  it('toggles a task pill with the keyboard and aria-pressed', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const brush = screen.getByRole('button', { name: 'Complete Brush teeth' });
    expect(brush).toHaveAttribute('aria-pressed', 'false');
    expect(brush).toHaveClass('focus-pill');
    brush.focus();
    expect(brush).toHaveFocus();
    await user.keyboard(' ');
    const done = screen.getByRole('button', { name: 'Undo Brush teeth' });
    expect(done).toHaveAttribute('aria-pressed', 'true');
    expect(done).toHaveClass('focus-pill--done');
    await user.click(done);
    expect(screen.getByRole('button', { name: 'Complete Brush teeth' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('does not toggle a preview routine', async () => {
    const user = userEvent.setup();
    render(<Harness interactive={false} />);
    const brush = screen.getByRole('button', { name: 'Complete Brush teeth' });
    expect(brush).toBeDisabled();
    await user.click(brush);
    expect(brush).toHaveAttribute('aria-pressed', 'false');
  });
});