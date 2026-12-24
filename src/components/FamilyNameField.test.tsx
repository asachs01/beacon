import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_SAVE_DELAY_MS } from '../hooks/useSettings';
import { FamilyNameField } from './FamilyNameField';

describe('FamilyNameField', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows Saved after the settings debounce settles', () => {
    const onChange = vi.fn();
    render(<FamilyNameField value="Rivera" onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Family Name'), { target: { value: 'Riveras' } });
    expect(onChange).toHaveBeenCalledWith('Riveras');
    expect(screen.queryByRole('status')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(SETTINGS_SAVE_DELAY_MS);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
  });

  it('shows Saved on blur without waiting for the full debounce', () => {
    const onChange = vi.fn();
    render(<FamilyNameField value="Rivera" onChange={onChange} />);

    const input = screen.getByLabelText('Family Name');
    fireEvent.change(input, { target: { value: 'Sachs' } });
    fireEvent.blur(input);

    expect(screen.getByRole('status')).toHaveTextContent('Saved');
  });

  it('hides Saved while the user keeps typing', () => {
    const onChange = vi.fn();
    render(<FamilyNameField value="Rivera" onChange={onChange} />);

    const input = screen.getByLabelText('Family Name');
    fireEvent.change(input, { target: { value: 'R' } });
    act(() => {
      vi.advanceTimersByTime(SETTINGS_SAVE_DELAY_MS);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Saved');

    fireEvent.change(input, { target: { value: 'Ri' } });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
