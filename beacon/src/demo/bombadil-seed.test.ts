import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_MEMBERS, DEMO_SETTINGS } from './fixtures';
import { applyBombadilDemoSeed, demoBombadilRequested } from './bombadil-seed';

describe('bombadil demo seed', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    window.history.replaceState({}, '', '/');
  });

  it('is off without the query flag', () => {
    vi.stubEnv('VITE_DEMO', 'true');
    window.history.replaceState({}, '', '/');
    expect(demoBombadilRequested()).toBe(false);
  });

  it('turns on for ?bombadil=1 in the demo build', () => {
    vi.stubEnv('VITE_DEMO', 'true');
    window.history.replaceState({}, '', '/?bombadil=1');
    expect(demoBombadilRequested()).toBe(true);
  });

  it.each(['0', 'false', 'no'])('stays off for ?bombadil=%s', (value) => {
    vi.stubEnv('VITE_DEMO', 'true');
    window.history.replaceState({}, '', `/?bombadil=${value}`);
    expect(demoBombadilRequested()).toBe(false);
  });

  it('seeds PIN lock and short screensaver without plaintext digits', () => {
    vi.stubEnv('VITE_DEMO', 'true');
    window.history.replaceState({}, '', '/?bombadil=1&display=sam-rivera');
    const { settings, members } = applyBombadilDemoSeed({ ...DEMO_SETTINGS }, [...DEMO_MEMBERS]);
    expect(settings.screenSaverEnabled).toBe(true);
    expect(settings.dimTimeout).toBeCloseTo(3 / 60);
    expect(settings.screenSaverTimeout).toBeCloseTo(3 / 60);
    expect(settings.dashboardEditAccess).toBe('pin');
    expect(settings.kioskMode).toBe(true);
    expect(settings.nightModeEnabled).toBe(true);
    expect(settings.nightModeOverride).toBe('on');
    const alex = members.find((member) => member.id === 'alex-rivera');
    expect(alex?.hasPin).toBe(true);
    expect(alex?.pin).toBeUndefined();
    expect(JSON.stringify(members)).not.toMatch(/"pin"\s*:\s*"/);
  });
});
