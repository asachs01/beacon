import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SetupChecklist } from './SetupChecklist';

describe('SetupChecklist', () => {
  it('lists first-run steps and opens the matching settings section', async () => {
    const onOpenSection = vi.fn();
    const onSkip = vi.fn();
    render(
      <SetupChecklist
        progress={{ family: false, calendars: true, weather: true, pin: false }}
        onOpenSection={onOpenSection}
        onSkip={onSkip}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Finish setting up Beacon' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add family members/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Connect calendars/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Set weather location/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Set a family PIN/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Add family members/i }));
    expect(onOpenSection).toHaveBeenCalledWith('family');

    await userEvent.click(screen.getByRole('button', { name: /Connect calendars/i }));
    expect(onOpenSection).toHaveBeenCalledWith('calendar');

    await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(onSkip).toHaveBeenCalled();
  });
});
