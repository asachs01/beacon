import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRef, type ComponentProps } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { HiddenCornerGesture, type HiddenCornerGestureHandle } from './HiddenCornerGesture';
import { HIDDEN_GESTURE_IDLE_MS } from '../display/hidden-gesture';

function setup(props: Partial<ComponentProps<typeof HiddenCornerGesture>> = {}) {
  const onGrantedChange = vi.fn();
  const ref = createRef<HiddenCornerGestureHandle>();
  render(
    <HiddenCornerGesture
      ref={ref}
      purpose="kiosk"
      corner="left"
      members={[]}
      onGrantedChange={onGrantedChange}
      {...props}
    />,
  );
  return { onGrantedChange, ref };
}

function hotZone() {
  return screen.getByRole('button', { name: 'Hidden controls' });
}

const ACCEPTED_PINS = new Set(['1234', '4321']);

function mockPinFetch(impl?: typeof fetch) {
  vi.stubGlobal('fetch', impl ?? (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { pin?: string };
    const ok = ACCEPTED_PINS.has(body.pin ?? '');
    return new Response(JSON.stringify(ok ? { ok: true, memberId: 'ada' } : { ok: false }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }));
}

describe('HiddenCornerGesture', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockPinFetch();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('keeps kiosk navigation hidden until a 2 second press in the top corner', () => {
    const { onGrantedChange } = setup();
    expect(onGrantedChange).toHaveBeenLastCalledWith(false);
    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(1999); });
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
    act(() => { vi.advanceTimersByTime(1); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reveals kiosk navigation after 3 quick taps', () => {
    const { onGrantedChange } = setup();
    const zone = hotZone();
    for (let i = 0; i < 3; i += 1) {
      fireEvent.pointerDown(zone, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
      fireEvent.pointerUp(zone, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
      act(() => { vi.advanceTimersByTime(120); });
    }
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
  });

  it('ignores a swipe that leaves the corner', () => {
    const { onGrantedChange } = setup();
    const zone = hotZone();
    fireEvent.pointerDown(zone, { button: 0, clientX: 4, clientY: 4, pointerId: 1 });
    fireEvent.pointerMove(zone, { clientX: 90, clientY: 4, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2500); });
    fireEvent.pointerUp(zone, { clientX: 90, clientY: 4, pointerId: 1 });
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
  });

  it('grants from a keyboard long-press of Escape, not a short tap', () => {
    const { onGrantedChange } = setup();
    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => { vi.advanceTimersByTime(1500); });
    fireEvent.keyUp(window, { key: 'Escape' });
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
  });

  it('grants from holding Enter on the focused hot zone, and from 3 quick presses', () => {
    const { onGrantedChange } = setup();
    const zone = hotZone();
    zone.focus();
    fireEvent.keyDown(zone, { key: 'Enter' });
    fireEvent.keyUp(zone, { key: 'Enter' });
    fireEvent.keyDown(zone, { key: 'Enter' });
    fireEvent.keyUp(zone, { key: 'Enter' });
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
    fireEvent.keyDown(zone, { key: 'Enter' });
    fireEvent.keyUp(zone, { key: 'Enter' });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
  });

  it('asks for a family PIN before revealing navigation', async () => {
    const { onGrantedChange } = setup({ members: [{ hasPin: true }, { pin: '' }] });
    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
    const input = screen.getByLabelText('PIN');
    fireEvent.change(input, { target: { value: '0000' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Show navigation' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('That PIN is not recognized.');
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);

    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Show navigation' }));
    });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
  });

  it('stays locked when Beacon cannot be reached, even if the typed PIN matches a cached value', async () => {
    mockPinFetch(async () => {
      throw new Error('offline');
    });
    const { onGrantedChange } = setup({ members: [{ pin: '1234', hasPin: true }] });
    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Show navigation' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Can\'t reach Beacon. Check the connection and try again.');
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  describe('when the server throttles PIN attempts (#371)', () => {
    const pinLocked = (retryAfter: number) => new Response(
      JSON.stringify({ error: 'pin_locked', retryAfter }),
      {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': String(retryAfter) },
      },
    );
    const pinResult = (ok: boolean) => new Response(JSON.stringify({ ok }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

    function openKidDisplayPin() {
      const view = setup({
        purpose: 'kid-display',
        memberName: 'Sam',
        members: [{ hasPin: true }],
      });
      act(() => { view.ref.current?.request(); });
      return view;
    }

    async function enterPin(pin: string) {
      fireEvent.change(screen.getByLabelText('PIN'), { target: { value: pin } });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
      });
    }

    it('shows the lockout minutes for a correct PIN and stays locked', async () => {
      mockPinFetch(async () => pinLocked(900));
      const { onGrantedChange } = openKidDisplayPin();
      await enterPin('1234');

      expect(screen.getByRole('alert')).toHaveTextContent('Too many tries. Try again in 15 min.');
      expect(screen.queryByText('That PIN is not recognized.')).not.toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(onGrantedChange).not.toHaveBeenCalledWith(true);

      fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1' } });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(onGrantedChange).not.toHaveBeenCalledWith(true);
    });

    it('rejects a wrong PIN, asks for a short wait, then accepts the correct PIN', async () => {
      const replies = [pinResult(false), pinLocked(1), pinResult(true)];
      mockPinFetch(async () => replies.shift()!);
      const { onGrantedChange } = openKidDisplayPin();

      await enterPin('9999');
      expect(screen.getByRole('alert')).toHaveTextContent('That PIN is not recognized.');

      await enterPin('1234');
      expect(screen.getByRole('alert')).toHaveTextContent('Too many incorrect attempts. Try again in a moment.');
      expect(screen.queryByText('That PIN is not recognized.')).not.toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(onGrantedChange).not.toHaveBeenCalledWith(true);

      await enterPin('1234');
      expect(onGrantedChange).toHaveBeenLastCalledWith(true);
    });
  });

  it('starts guest mode from the guest PIN without granting kiosk navigation', () => {
    const onEnterGuest = vi.fn();
    const { onGrantedChange } = setup({
      members: [{ pin: '1234' }],
      guestPin: '9876',
      onEnterGuest,
    });
    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '9876' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onEnterGuest).toHaveBeenCalledOnce();
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
  });

  it('leaves guest mode on a family PIN and does not exit kiosk', async () => {
    const onExitGuest = vi.fn();
    const { onGrantedChange } = setup({
      members: [{ hasPin: true }],
      guestPin: '9876',
      guestActive: true,
      onExitGuest,
    });
    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '9876' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Leave guest mode' }));
    });
    expect(onExitGuest).not.toHaveBeenCalled();
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);

    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Leave guest mode' }));
    });
    expect(onExitGuest).toHaveBeenCalledOnce();
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
  });

  it('leaves a no-timeout guest session with the guest PIN when no family PIN is set', () => {
    const onExitGuest = vi.fn();
    const { onGrantedChange } = setup({
      members: [],
      guestPin: '9876',
      guestActive: true,
      onExitGuest,
    });
    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.getByText('Enter the guest PIN to leave guest mode.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '9876' } });
    fireEvent.click(screen.getByRole('button', { name: 'Leave guest mode' }));
    expect(onExitGuest).toHaveBeenCalledOnce();
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
  });

  it('leaves guest mode with no PIN when neither a family PIN nor a guest PIN is set', () => {
    const onExitGuest = vi.fn();
    const { onGrantedChange } = setup({
      purpose: 'kid-display',
      memberName: 'Sam',
      members: [],
      guestPin: '',
      guestActive: true,
      onExitGuest,
    });
    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(onExitGuest).toHaveBeenCalledOnce();
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/Exit Sam/)).not.toBeInTheDocument();
  });

  it('hides revealed navigation after 15 seconds of inactivity', () => {
    const { onGrantedChange } = setup();
    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
    act(() => { vi.advanceTimersByTime(HIDDEN_GESTURE_IDLE_MS); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(false);
  });

  it('keeps the hot zone mounted through a long-press grant until the pointer is released', () => {
    const { onGrantedChange } = setup();
    const zone = hotZone();
    fireEvent.pointerDown(zone, { button: 0, clientX: 8, clientY: 8, pointerId: 7 });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
    // Capture target must survive until pointerup so Chromium does not invent a stuck mouse (#432).
    // aria-hidden while granted; still in the DOM for the active pointer.
    expect(document.querySelector('.kiosk-reveal-hotzone')).toBe(zone);
    expect(zone.getAttribute('aria-hidden')).toBe('true');
    fireEvent.pointerUp(zone, { button: 0, clientX: 8, clientY: 8, pointerId: 7 });
    expect(document.querySelector('.kiosk-reveal-hotzone')).toBeNull();
  });

  it('auto-hides after a touch triple-tap reveal once idle', () => {
    const { onGrantedChange } = setup();
    const zone = hotZone();
    for (let i = 0; i < 3; i += 1) {
      fireEvent.pointerDown(zone, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
      fireEvent.pointerUp(zone, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
      act(() => { vi.advanceTimersByTime(120); });
    }
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
    // Spurious events from the granting pointer must not pin the hide timer.
    fireEvent.pointerUp(window, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(HIDDEN_GESTURE_IDLE_MS); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(false);
  });

  it('still hides when the idle check first runs slightly early', () => {
    const { onGrantedChange } = setup();
    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
    // The old one-shot timeout could fire 1ms early, get ignored, and never retry.
    act(() => { vi.advanceTimersByTime(HIDDEN_GESTURE_IDLE_MS - 500); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(false);
  });

  it('resets the hide timer while the navigation is being used', () => {
    const { onGrantedChange } = setup();
    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => { vi.advanceTimersByTime(2000); });
    act(() => { vi.advanceTimersByTime(10_000); });
    fireEvent.pointerDown(document.body, { button: 0, clientX: 200, clientY: 200, pointerId: 2 });
    act(() => { vi.advanceTimersByTime(HIDDEN_GESTURE_IDLE_MS - 1); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(false);
  });

  it('puts the hot zone on the right when the sidebar is on the right', () => {
    setup({ corner: 'right' });
    expect(hotZone().className).toContain('kiosk-reveal-hotzone--right');
  });

  it('confirms before leaving Kid Display when no PIN is set', () => {
    const { onGrantedChange, ref } = setup({
      purpose: 'kid-display',
      memberName: 'Sam',
      members: [],
    });
    act(() => { ref.current?.request(); });
    expect(screen.getByRole('dialog')).toHaveTextContent('Exit Sam’s display and return to Beacon?');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onGrantedChange).not.toHaveBeenCalledWith(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => { ref.current?.request(); });
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
  });

  it('grants Kid Display parent unlock immediately when no PIN is set', () => {
    const { onGrantedChange, ref } = setup({
      purpose: 'kid-display',
      memberName: 'Sam',
      members: [],
      parentMenu: true,
    });
    act(() => { ref.current?.request(); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
    act(() => { ref.current?.reset(); });
    expect(onGrantedChange).toHaveBeenLastCalledWith(false);
  });

  it('requires a PIN to leave Kid Display when one is configured', async () => {
    const { onGrantedChange, ref } = setup({
      purpose: 'kid-display',
      memberName: 'Sam',
      members: [{ hasPin: true }],
    });
    act(() => { ref.current?.request(); });
    expect(screen.queryByText(/Exit Sam/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '4321' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
  });

  it('asks for a family PIN before Kid Display parent unlock', async () => {
    const { onGrantedChange, ref } = setup({
      purpose: 'kid-display',
      memberName: 'Sam',
      members: [{ hasPin: true }],
      parentMenu: true,
    });
    act(() => { ref.current?.request(); });
    expect(screen.getByRole('dialog')).toHaveTextContent('Enter a family PIN to continue.');
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '4321' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    });
    expect(onGrantedChange).toHaveBeenLastCalledWith(true);
  });

  it('keeps the PIN dialog open after a leftover backdrop click from the corner gesture', () => {
    setup({ members: [{ hasPin: true }] });
    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('PIN')).toHaveFocus();

    // Chromium/touch kiosks (and OSK extensions that focus the field) can deliver a
    // leftover click on the newly mounted backdrop without any intentional dismiss.
    fireEvent.pointerUp(document.body, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    fireEvent.click(document.querySelector('.kiosk-reveal-backdrop')!);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('PIN')).toBeInTheDocument();
  });

  it('keeps the PIN dialog open after a leftover click following triple-tap', () => {
    setup({ members: [{ hasPin: true }] });
    const zone = hotZone();
    for (let i = 0; i < 3; i += 1) {
      fireEvent.pointerDown(zone, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
      fireEvent.pointerUp(zone, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
      act(() => { vi.advanceTimersByTime(120); });
    }
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(document.querySelector('.kiosk-reveal-backdrop')!);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('still closes the PIN dialog with Cancel or Escape', () => {
    setup({ members: [{ hasPin: true }] });
    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.pointerDown(hotZone(), { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('dismisses an abandoned confirm with Escape', () => {
    const { ref } = setup({ purpose: 'kid-display', memberName: 'Sam', members: [] });
    act(() => { ref.current?.request(); });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
