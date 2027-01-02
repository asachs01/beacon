import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Leaderboard } from './Leaderboard';

const getEarningsForPeriod = vi.fn(async () => []);
const getStreakForMember = vi.fn(() => 0);
const members: never[] = [];

vi.mock('../hooks/useChores', () => ({
  useChores: () => ({ getEarningsForPeriod, getStreakForMember }),
}));
vi.mock('../hooks/useFamily', () => ({ useFamily: () => ({ members }) }));
vi.mock('../hooks/useSettings', () => ({ useSettings: () => ({ settings: { currencySymbol: '$' } }) }));

function panel(): HTMLElement {
  return screen.getByText('Leaderboard').closest<HTMLElement>('.slide-panel')!;
}

describe('Leaderboard panel', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    onClose.mockClear();
  });

  it('is inert only while closed (#366)', () => {
    const { rerender } = render(<Leaderboard open={false} onClose={onClose} />);
    expect(panel()).toHaveAttribute('inert');

    rerender(<Leaderboard open onClose={onClose} />);
    expect(panel()).not.toHaveAttribute('inert');

    rerender(<Leaderboard open={false} onClose={onClose} />);
    expect(panel()).toHaveAttribute('inert');
  });

  it('closes on Escape while open (#366)', () => {
    render(<Leaderboard open onClose={onClose} />);
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores Escape while closed', () => {
    const { rerender } = render(<Leaderboard open={false} onClose={onClose} />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    rerender(<Leaderboard open onClose={onClose} />);
    rerender(<Leaderboard open={false} onClose={onClose} />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves Escape to a modal prompt above the panel', () => {
    render(
      <>
        <Leaderboard open onClose={onClose} />
        <div role="dialog" aria-modal="true"><input aria-label="PIN" /></div>
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText('PIN'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
