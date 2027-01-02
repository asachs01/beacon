import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { KidTaskFields } from './KidTaskFields';

describe('KidTaskFields', () => {
  it('uses the themed form styles for Due by and Photo (#370)', () => {
    render(<KidTaskFields icon="" photo="" dueBy="" onChange={vi.fn()} />);
    const due = screen.getByLabelText('Due by');
    const photo = screen.getByLabelText('Photo');
    expect(due).toHaveAttribute('type', 'time');
    expect(photo).toHaveAttribute('type', 'file');
    for (const input of [due, photo]) expect(input).toHaveClass('form-input');
    for (const label of ['Due by', 'Photo']) expect(screen.getByText(label)).toHaveClass('form-label');
  });
});
