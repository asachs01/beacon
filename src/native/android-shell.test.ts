import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ANDROID_SHELL_FLAG,
  ANDROID_SHELL_UA_TOKEN,
  androidShellMarkerPresent,
} from './android-shell';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

describe('Android shell marker', () => {
  it('matches the WebView user-agent suffix and the injected window flag', () => {
    const config = readFileSync(join(root, 'capacitor.config.ts'), 'utf8');
    const policy = readFileSync(
      join(root, 'android/app/src/main/java/com/sachshaus/beacon/RemoteShellPolicy.java'),
      'utf8',
    );
    expect(config).toContain(`appendUserAgent: '${ANDROID_SHELL_UA_TOKEN}'`);
    expect(policy).toContain(`ANDROID_SHELL_FLAG = "${ANDROID_SHELL_FLAG}"`);
    expect(ANDROID_SHELL_UA_TOKEN).toBe('BeaconAndroidShell');
    expect(ANDROID_SHELL_FLAG).toBe('__beaconAndroidShell');
  });

  it('is present for the user-agent token or the injected flag, and absent otherwise', () => {
    expect(androidShellMarkerPresent({ userAgent: 'Mozilla/5.0 BeaconAndroidShell' })).toBe(true);
    expect(androidShellMarkerPresent({ userAgent: 'Mozilla/5.0 BeaconAndroidShell Extra' })).toBe(true);
    expect(androidShellMarkerPresent({ beaconAndroidShell: true, userAgent: 'Mozilla/5.0' })).toBe(true);
    expect(androidShellMarkerPresent({ userAgent: 'Mozilla/5.0 (Linux; Android 10; wv)' })).toBe(false);
    expect(androidShellMarkerPresent({ userAgent: '' })).toBe(false);
    expect(androidShellMarkerPresent({})).toBe(false);
  });
});
