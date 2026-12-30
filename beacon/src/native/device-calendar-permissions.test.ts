import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

describe('device calendar store permissions', () => {
  it('declares iOS calendar usage strings for full, write-only, and legacy access', () => {
    const infoPlist = read('ios/App/App/Info.plist');
    expect(infoPlist).toContain('NSCalendarsFullAccessUsageDescription');
    expect(infoPlist).toContain('NSCalendarsWriteOnlyAccessUsageDescription');
    expect(infoPlist).toContain('NSCalendarsUsageDescription');
    expect(infoPlist).toContain(
      'Beacon shows your calendars and lets you add, edit and delete events in them.',
    );
  });

  it('declares Android READ_CALENDAR and WRITE_CALENDAR', () => {
    const manifest = read('android/app/src/main/AndroidManifest.xml');
    expect(manifest).toContain('android.permission.READ_CALENDAR');
    expect(manifest).toContain('android.permission.WRITE_CALENDAR');
  });

  it('documents that device calendar event payloads are not Beacon-collected data', () => {
    const privacy = read('ios/App/App/PrivacyInfo.xcprivacy');
    expect(privacy).toMatch(/device-calendar|EventKit/i);
    expect(privacy).toMatch(/never leaves the device|not included in Beacon/i);
  });

  it('keeps Capacitor calendar plugin compatible with Capacitor 8.x', () => {
    const pkg = JSON.parse(read('package.json')) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies['@ebarooni/capacitor-calendar']).toMatch(/\^?8\./);
    expect(pkg.dependencies['@capacitor/core']).toMatch(/\^?8\./);
  });
});
