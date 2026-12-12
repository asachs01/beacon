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
  it('toggles a pill button and exposes aria-pressed', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'Complete Feed the dog' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveClass('focus-pill');
    expect(button).toHaveTextContent('🐕');
    expect(button).toHaveTextContent('Feed the dog');
    expect(button).toHaveTextContent('$1.00');
    expect(button.querySelector('.focus-pill-check')).toBeNull();

    await user.click(button);
    const done = screen.getByRole('button', { name: 'Undo Feed the dog' });
    expect(done).toHaveAttribute('aria-pressed', 'true');
    expect(done).toHaveClass('focus-pill--done');
    expect(done.querySelector('.focus-pill-check')).not.toBeNull();

    done.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Complete Feed the dog' })).toHaveAttribute('aria-pressed', 'false');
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
});
