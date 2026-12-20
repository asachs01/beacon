import { afterEach, describe, expect, it } from 'vitest';
import { enterDemoMode, exitDemoMode, isDemoMode, RUNTIME_DEMO_FLAG } from './mode';

describe('runtime demo mode', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('is off until Try Demo is entered', () => {
    expect(isDemoMode()).toBe(false);
    enterDemoMode();
    expect(localStorage.getItem(RUNTIME_DEMO_FLAG)).toBe('1');
    expect(isDemoMode()).toBe(true);
    expect(JSON.parse(localStorage.getItem('beacon_family_members') ?? '[]')).toHaveLength(4);
  });

  it('clears the runtime flag on exit', () => {
    enterDemoMode();
    exitDemoMode();
    expect(localStorage.getItem(RUNTIME_DEMO_FLAG)).toBeNull();
    expect(isDemoMode()).toBe(false);
  });
});
