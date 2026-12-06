import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FamilyFilter } from './FamilyFilter';
import type { CalendarInfo } from '../types';

const calendars: CalendarInfo[] = [
  { id: 'cal-mom', name: 'Mom', color: '#10b981' },
  { id: 'cal-dad', name: 'Dad', color: '#8b5cf6' },
  { id: 'cal-school', name: 'School', color: '#f97316' },
];

describe('FamilyFilter calendar pills', () => {
  it('keeps the pill and shows the off state when a tap hides the calendar', () => {
    const onToggle = vi.fn();
    render(
      <FamilyFilter
        calendars={calendars}
        hiddenCalendars={new Set(['cal-mom'])}
        onToggle={onToggle}
      />,
    );

    const pill = screen.getByRole('button', { name: 'Mom' });
    expect(pill).toHaveClass('filter-pill--hidden');
    expect(pill).toHaveAttribute('aria-pressed', 'false');
    expect(pill.querySelector('.filter-dot')).toHaveStyle({ backgroundColor: 'rgb(209, 213, 219)' });
    expect(screen.getByRole('button', { name: 'Dad' })).toHaveClass('filter-pill--active');

    fireEvent.click(pill);
    expect(onToggle).toHaveBeenCalledWith('cal-mom');
  });

  it('shows an on pill and toggles it off', () => {
    const onToggle = vi.fn();
    render(
      <FamilyFilter
        calendars={calendars}
        hiddenCalendars={new Set()}
        onToggle={onToggle}
      />,
    );

    const pill = screen.getByRole('button', { name: 'Dad' });
    expect(pill).toHaveClass('filter-pill--active');
    expect(pill).toHaveAttribute('aria-pressed', 'true');
    expect(pill.querySelector('.filter-dot')).toHaveStyle({ backgroundColor: 'rgb(139, 92, 246)' });

    fireEvent.click(pill);
    expect(onToggle).toHaveBeenCalledWith('cal-dad');
  });

  it('removes the pill when Settings permanently hides the calendar', () => {
    render(
      <FamilyFilter
        calendars={calendars}
        hiddenCalendars={new Set(['cal-dad'])}
        permanentlyHiddenCalendars={['cal-school']}
        onToggle={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'School' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dad' })).toHaveClass('filter-pill--hidden');
    expect(screen.getByRole('button', { name: 'Mom' })).toBeInTheDocument();
  });
});
