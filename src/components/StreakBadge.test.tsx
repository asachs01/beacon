import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StreakBadge } from './StreakBadge';

const streak = {
  member_id: 'sam',
  current: 4,
  longest: 9,
  last_completed: '2026-06-17T10:00:00.000Z',
};

describe('StreakBadge accessibility', () => {
  it('keeps the visible count in the accessible name and describes the longest streak', () => {
    render(<StreakBadge streak={streak} />);
    const button = screen.getByRole('button', { name: '4' });
    expect(button).toHaveAccessibleName('4');
    expect(button).toHaveAccessibleDescription(/Longest streak:\s*9/);
    expect(button).not.toHaveAttribute('title');
    expect(button.textContent).toContain('4');
  });

  it('updates the accessible name to the visible Best label when toggled', async () => {
    const user = userEvent.setup();
    render(<StreakBadge streak={streak} />);
    const button = screen.getByRole('button', { name: '4' });
    await user.click(button);
    expect(screen.getByRole('button', { name: /Best:\s*9/ })).toBeInTheDocument();
  });
});
