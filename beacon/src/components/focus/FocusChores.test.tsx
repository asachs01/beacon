import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Chore } from '../../types/family';
import { FocusChores } from './FocusChores';

const chore: Chore = {
  id: 'dog',
  name: 'Feed the dog',
  assigned_to: ['sam'],
  frequency: 'daily',
  value_cents: 100,
  icon: '🐕',
};

function Harness() {
  const [done, setDone] = useState(false);
  return (
    <FocusChores
      chores={[chore]}
      completedIds={new Set(done ? ['dog'] : [])}
      currencySymbol="$"
      onToggle={() => setDone((value) => !value)}
    />
  );
}

describe('FocusChores big buttons', () => {
  it('completes a chore and shows Done! while leaving finished items out of the list', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'Complete Feed the dog' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveClass('focus-pill');
    expect(button).toHaveTextContent('🐕');
    expect(button).toHaveTextContent('Feed the dog');
    expect(button).toHaveTextContent('$1.00');
    expect(screen.getByTestId('focus-chores-count')).toHaveTextContent('0/1');

    await user.click(button);
    // Finished chores move to the Done tray; the card keeps the full count (#424).
    expect(screen.getByTestId('focus-chores-count')).toHaveTextContent('Done!');
    expect(screen.queryByRole('button', { name: 'Complete Feed the dog' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo Feed the dog' })).toBeNull();
  });

  it('counts completed chores against the full list, not only remaining open ones (#424)', () => {
    const chores: Chore[] = [
      { ...chore, id: 'a', name: 'Make bed' },
      { ...chore, id: 'b', name: 'Feed dog' },
      { ...chore, id: 'c', name: 'Clear dishes' },
    ];
    const { rerender } = render(
      <FocusChores
        chores={chores}
        completedIds={new Set()}
        currencySymbol="$"
        onToggle={() => {}}
      />,
    );
    expect(screen.getByTestId('focus-chores-count')).toHaveTextContent('0/3');

    rerender(
      <FocusChores
        chores={chores}
        completedIds={new Set(['a'])}
        currencySymbol="$"
        onToggle={() => {}}
      />,
    );
    expect(screen.getByTestId('focus-chores-count')).toHaveTextContent('1/3');
    expect(screen.queryByRole('button', { name: 'Complete Make bed' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Complete Feed dog' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Complete Clear dishes' })).toBeInTheDocument();
  });

  it('keeps a 150px target and skips motion when requested', () => {
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '../../styles/focus.css'),
      'utf8',
    );
    expect(css).toMatch(/\.focus-pill\s*\{[^}]*min-height:\s*150px/);
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toMatch(/font-size:\s*0\.875rem/);
    expect(css).toContain('focus-pill--completing');
  });

  it('does not animate when reduced motion is requested', () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    })) as typeof window.matchMedia;
    try {
      const onToggle = vi.fn();
      render(
        <FocusChores
          chores={[chore]}
          completedIds={new Set()}
          currencySymbol="$"
          onToggle={onToggle}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Complete Feed the dog' }));
      expect(onToggle).toHaveBeenCalledWith('dog');
      expect(screen.getByRole('button', { name: 'Complete Feed the dog' })).not.toHaveClass('focus-pill--completing');
    } finally {
      window.matchMedia = original;
    }
  });

  it('shows multi-count progress and a decrement control while under the cap', () => {
    const onToggle = vi.fn();
    const onDecrement = vi.fn();
    const multi: Chore = { ...chore, max_completions: 2 };
    const { rerender } = render(
      <FocusChores
        chores={[multi]}
        completedIds={new Set()}
        periodCounts={{ dog: 0 }}
        currencySymbol="$"
        onToggle={onToggle}
        onDecrement={onDecrement}
      />,
    );
    expect(screen.getByText('0/2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Undo one completion/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Feed the dog' }));
    expect(onToggle).toHaveBeenCalledWith('dog');

    rerender(
      <FocusChores
        chores={[multi]}
        completedIds={new Set()}
        periodCounts={{ dog: 1 }}
        currencySymbol="$"
        onToggle={onToggle}
        onDecrement={onDecrement}
      />,
    );
    expect(screen.getByText('1/2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Undo one completion of Feed the dog/i }));
    expect(onDecrement).toHaveBeenCalledWith('dog');

    rerender(
      <FocusChores
        chores={[multi]}
        completedIds={new Set(['dog'])}
        periodCounts={{ dog: 2 }}
        currencySymbol="$"
        onToggle={onToggle}
        onDecrement={onDecrement}
      />,
    );
    expect(screen.getByTestId('focus-chores-count')).toHaveTextContent('Done!');
    expect(screen.queryByRole('button', { name: 'Complete Feed the dog' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Undo one completion/i })).toBeNull();
  });
});
