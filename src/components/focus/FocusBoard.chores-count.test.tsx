import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Chore } from '../../types/family';
import { FocusBoard } from './FocusBoard';

vi.mock('./kid-sound', () => ({
  playKidChime: vi.fn(),
}));

const CHORES: Chore[] = [
  {
    id: 'bed',
    name: 'Make bed',
    assigned_to: ['sam'],
    frequency: 'daily',
    value_cents: 0,
    icon: '🛏️',
  },
  {
    id: 'dog',
    name: 'Feed dog',
    assigned_to: ['sam'],
    frequency: 'daily',
    value_cents: 0,
    icon: '🐕',
  },
  {
    id: 'dishes',
    name: 'Clear dishes',
    assigned_to: ['sam'],
    frequency: 'daily',
    value_cents: 0,
    icon: '🍽️',
  },
];

function BoardHarness() {
  const [completed, setCompleted] = useState<Set<string>>(new Set());
  return (
    <FocusBoard
      younger={false}
      nowNext={false}
      routine={null}
      later={[]}
      isTaskCompleted={() => false}
      onToggleTask={() => {}}
      chores={CHORES}
      completedChoreIds={completed}
      onToggleChore={(choreId) => {
        setCompleted((prev) => {
          const next = new Set(prev);
          if (next.has(choreId)) next.delete(choreId);
          else next.add(choreId);
          return next;
        });
      }}
      currencySymbol="$"
      timeFormat="12h"
      sounds={false}
      intensity="medium"
      speechReady={false}
      onSpeak={() => {}}
      onCheered={() => {}}
      onCelebrate={() => {}}
    />
  );
}

describe('FocusBoard chores counter (#424)', () => {
  it('keeps Chores header progress in sync after a child finishes a chore', () => {
    render(<BoardHarness />);

    expect(screen.getByTestId('focus-chores-count')).toHaveTextContent('0/3');
    expect(screen.getByText(/0 of 3/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Make bed' }));

    // Today progress and the Chores card must agree (was 0/2 before the fix).
    expect(screen.getByTestId('focus-chores-count')).toHaveTextContent('1/3');
    expect(screen.getByText(/1 of 3/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete Make bed' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo Make bed' })).toBeInTheDocument();
  });
});
