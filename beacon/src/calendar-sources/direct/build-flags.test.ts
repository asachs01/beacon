import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  envFlagEnabled,
  isAnyDirectCalendarProviderConfigured,
  isGoogleSignInConfigured,
  isIcloudSignInConfigured,
  isMicrosoftSignInConfigured,
} from './config';

const workflowsDir = join(process.cwd(), '.github/workflows');

describe('direct calendar build flags', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('treats empty and unknown flag values as off', () => {
    expect(envFlagEnabled('VITE_DIRECT_ICLOUD')).toBe(false);
    vi.stubEnv('VITE_DIRECT_ICLOUD', '');
    expect(envFlagEnabled('VITE_DIRECT_ICLOUD')).toBe(false);
    vi.stubEnv('VITE_DIRECT_ICLOUD', 'maybe');
    expect(envFlagEnabled('VITE_DIRECT_ICLOUD')).toBe(false);
  });

  it('enables iCloud only when VITE_DIRECT_ICLOUD is an explicit truthy flag', () => {
    expect(isIcloudSignInConfigured()).toBe(false);
    for (const value of ['1', 'true', 'TRUE', 'yes', 'on']) {
      vi.stubEnv('VITE_DIRECT_ICLOUD', value);
      expect(isIcloudSignInConfigured()).toBe(true);
    }
  });

  it('reports no direct providers when every gate is off', () => {
    expect(isGoogleSignInConfigured('ios')).toBe(false);
    expect(isMicrosoftSignInConfigured()).toBe(false);
    expect(isIcloudSignInConfigured()).toBe(false);
    expect(isAnyDirectCalendarProviderConfigured('ios')).toBe(false);
  });

  it('reports a direct provider when only iCloud is gated on', () => {
    vi.stubEnv('VITE_DIRECT_ICLOUD', 'true');
    expect(isAnyDirectCalendarProviderConfigured('web')).toBe(true);
  });

  it('wires VITE_DIRECT_ICLOUD only into the iOS TestFlight build path', () => {
    const files = readdirSync(workflowsDir).filter((name) => name.endsWith('.yml'));
    const hits: string[] = [];
    for (const name of files) {
      const text = readFileSync(join(workflowsDir, name), 'utf8');
      if (/VITE_DIRECT_ICLOUD/.test(text)) hits.push(name);
    }
    expect(hits).toEqual(['ios-testflight.yml']);

    const testflight = readFileSync(join(workflowsDir, 'ios-testflight.yml'), 'utf8');
    expect(testflight).toMatch(/VITE_DIRECT_ICLOUD:\s*'true'/);

    const release = readFileSync(join(workflowsDir, 'release.yml'), 'utf8');
    expect(release).toMatch(/uses:\s*\.\/\.github\/workflows\/ios-testflight\.yml/);
    expect(release).not.toMatch(/VITE_DIRECT_ICLOUD/);

    for (const name of ['ci.yml', 'android-on-device-e2e.yml', 'ios-xcode27-verify.yml']) {
      const text = readFileSync(join(workflowsDir, name), 'utf8');
      expect(text).not.toMatch(/VITE_DIRECT_ICLOUD/);
    }
  });
});
