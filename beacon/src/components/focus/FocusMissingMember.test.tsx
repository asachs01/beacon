import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { FocusMissingMember } from './FocusMissingMember';

describe('FocusMissingMember', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { pin?: string };
      const ok = body.pin === '2468';
      return new Response(JSON.stringify({ ok }), { status: 200 });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not leave until the family PIN is accepted', async () => {
    const onExit = vi.fn();
    render(<FocusMissingMember members={[{ hasPin: true }]} corner="left" onExit={onExit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onExit).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveTextContent('family PIN');
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '0000' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    });
    expect(onExit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '2468' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('asks to confirm when no family PIN is set', () => {
    const onExit = vi.fn();
    render(<FocusMissingMember members={[{ hasPin: false }]} corner="left" onExit={onExit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onExit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onExit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
