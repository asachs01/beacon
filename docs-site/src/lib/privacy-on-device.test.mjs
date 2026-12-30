/**
 * Regression: the privacy policy must describe on-device mode and must not
 * claim the app only works with a server. Also covers device-calendar
 * disclosures (matched to shipped on-device OS calendars) and a homepage
 * privacy-policy link.
 *
 *   node --test src/lib/privacy-on-device.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { stripMarkdownNonProse } from './docs-pages-deslop.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const privacyPath = path.resolve(here, '../content/docs/privacy.mdx');
const footerPath = path.resolve(here, '../components/Footer.astro');

describe('privacy policy on-device coverage', () => {
  it('covers on-device mode and no longer says the app does not work on its own', () => {
    const md = readFileSync(privacyPath, 'utf8');
    const prose = stripMarkdownNonProse(md);

    assert.match(md, /^## On-device mode$/m);
    assert.match(prose, /Use on this device \(no server\)/);
    assert.match(prose, /Open-Meteo/);
    assert.match(prose, /Beacon does not use your device's location/);
    assert.match(prose, /rounded to one decimal place/);
    assert.match(prose, /approximate location/);
    assert.match(prose, /Beacon fetches weather/);
    assert.match(prose, /PINs are checked on the device/);
    assert.match(md, /Weather data by \[Open-Meteo\.com\]/);
    assert.match(prose, /Export a backup first if you want to keep it/);
    assert.doesNotMatch(prose, /It does not work on its own/);
    assert.doesNotMatch(prose, /on-device vault/);
    assert.doesNotMatch(prose, /The app shows the credit/);
    assert.match(prose, /Outside on-device mode, the app connects to your server/);
  });

  it('covers device calendars only (no direct iCloud or Google/Microsoft yet)', () => {
    const md = readFileSync(privacyPath, 'utf8');
    const prose = stripMarkdownNonProse(md);
    const deviceBullet = md.match(/- \*\*Device calendars\.\*\*[^\n]+/)?.[0] ?? '';

    assert.match(prose, /Device calendars/);
    assert.match(prose, /Calendars on this device/);
    assert.match(prose, /Use device calendars/);
    assert.match(prose, /not earlier, and not on app launch/);
    assert.match(prose, /can add, edit and delete events/);
    assert.match(prose, /Beacon doesn't upload these events or copy them into backups/);
    assert.match(prose, /device may sync changes/);
    assert.match(prose, /on\/off setting, which calendar IDs you chose to show, and optional color overrides/);
    assert.match(prose, /does not include device calendar events/);
    assert.match(prose, /Turn off device calendars/);
    assert.match(md, /\| Calendar \(on-device mode, only after you tap \*\*Use device calendars\*\*\) \|/);
    assert.match(md, /READ_CALENDAR/);
    assert.match(md, /WRITE_CALENDAR/);
    assert.match(md, /\*\*Effective date:\*\* December 30, 2026/);
    assert.doesNotMatch(md, /\*\*Effective date:\*\* _\(hold draft/);
    assert.doesNotMatch(md, /OS calendar APIs/);
    assert.doesNotMatch(md, /event payloads/);
    assert.doesNotMatch(deviceBullet, /stay on the device|stay in the device calendar store/i);
    assert.doesNotMatch(prose, /Device calendars stay on the device/i);
    assert.doesNotMatch(prose, /Those events stay in the device calendar store/i);
    assert.doesNotMatch(prose, /app-specific password/);
    assert.doesNotMatch(prose, /caldav\.icloud\.com/);
    assert.doesNotMatch(prose, /Google Calendar API|Photos Picker|Microsoft Graph|OneDrive/);
    assert.doesNotMatch(prose, /Limited Use/);
  });

  it('covers Photo Frame system picker copies without cloud photo sign-in', () => {
    const md = readFileSync(privacyPath, 'utf8');
    const prose = stripMarkdownNonProse(md);
    const backups = md.match(/\*\*Backups\.\*\*[^\n]+/)?.[0] ?? '';
    const onDevice = md.match(/## On-device mode[\s\S]*?(?=\n## )/)?.[0] ?? '';

    assert.match(onDevice, /Photo Frame & screensaver/);
    assert.match(onDevice, /system picker/);
    assert.match(onDevice, /several pictures at once/);
    assert.match(onDevice, /does not ask for a photo-library permission/);
    assert.match(backups, /Photo Frame \/ screensaver photo copies with their index/);
    assert.doesNotMatch(onDevice, /Google Photos Picker|OneDrive|iCloud Calendar|Connect iCloud|app-specific password/i);
    assert.doesNotMatch(prose, /iCloud Calendar|caldav\.icloud\.com|Limited Use|Microsoft Graph/);
  });

  it('links the privacy policy from the shared site footer used on the homepage', () => {
    const footer = readFileSync(footerPath, 'utf8');
    assert.match(footer, /href=["']\/docs\/privacy\/["']/);
    assert.match(footer, /Privacy policy/);
  });
});
