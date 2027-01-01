import { describe, expect, it } from 'vitest';
import {
  isTouchDerivedMouseEvent,
  normalizePersonalFocusIdleMinutes,
  planPersonalFocusOpen,
} from './personal-focus';

describe('personal focus idle minutes (#422)', () => {
  it('defaults invalid values to 2 and caps at 30', () => {
    expect(normalizePersonalFocusIdleMinutes(undefined)).toBe(2);
    expect(normalizePersonalFocusIdleMinutes(-1)).toBe(2);
    expect(normalizePersonalFocusIdleMinutes(0)).toBe(0);
    expect(normalizePersonalFocusIdleMinutes(3.7)).toBe(4);
    expect(normalizePersonalFocusIdleMinutes(100)).toBe(30);
  });

  it('treats touch-derived mouse moves as idle-timer noise', () => {
    expect(isTouchDerivedMouseEvent({
      type: 'mousemove',
      sourceCapabilities: { firesTouchEvents: true },
    }, 0)).toBe(true);
    expect(isTouchDerivedMouseEvent({ type: 'mousemove' }, 1_000, 2_000)).toBe(true);
    expect(isTouchDerivedMouseEvent({ type: 'mousemove' }, 1_000, 3_000)).toBe(false);
    expect(isTouchDerivedMouseEvent({ type: 'keydown' }, 1_000, 1_100)).toBe(false);
  });
});

describe('planPersonalFocusOpen (#422)', () => {
  it('opens a session without a PIN when no Kid Display lock is active', () => {
    expect(planPersonalFocusOpen({
      memberId: 'ada',
      personalFocusEnabled: true,
      guestActive: false,
      lockedFocusMemberId: null,
      familyPinConfigured: true,
    })).toEqual({ type: 'open-session', memberId: 'ada' });
  });

  it('asks for the family PIN when opening personal focus while that member\'s Kid Display lock is active', () => {
    expect(planPersonalFocusOpen({
      memberId: 'ada',
      personalFocusEnabled: true,
      guestActive: false,
      lockedFocusMemberId: 'ada',
      familyPinConfigured: true,
    })).toEqual({
      type: 'require-lock-pin',
      memberId: 'ada',
      lockedMemberId: 'ada',
    });
  });

  it('still requires a PIN when tapping another member over an existing PIN-locked Kid Display', () => {
    expect(planPersonalFocusOpen({
      memberId: 'sam',
      personalFocusEnabled: true,
      guestActive: false,
      lockedFocusMemberId: 'ada',
      familyPinConfigured: true,
    })).toEqual({
      type: 'require-lock-pin',
      memberId: 'sam',
      lockedMemberId: 'ada',
    });
  });

  it('restores a PIN-less Kid Display lock instead of opening an ungated session', () => {
    expect(planPersonalFocusOpen({
      memberId: 'ada',
      personalFocusEnabled: true,
      guestActive: false,
      lockedFocusMemberId: 'ada',
      familyPinConfigured: false,
    })).toEqual({ type: 'restore-lock', lockedMemberId: 'ada' });
  });

  it('stays closed while guest mode is on', () => {
    expect(planPersonalFocusOpen({
      memberId: 'ada',
      personalFocusEnabled: true,
      guestActive: true,
      lockedFocusMemberId: null,
      familyPinConfigured: false,
    })).toEqual({ type: 'noop' });
  });
});
