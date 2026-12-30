/**
 * Regression: the privacy policy must describe on-device mode and must not
 * claim the app only works with a server. Covers device calendars, iCloud
 * Calendar, and a homepage privacy-policy link.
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

  it('covers device calendars with exact opt-in labels', () => {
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
  });

  it('covers iCloud Calendar CalDAV and app-specific password limits', () => {
    const md = readFileSync(privacyPath, 'utf8');
    const prose = stripMarkdownNonProse(md);

    assert.match(prose, /iCloud Calendar/);
    assert.match(prose, /Connect iCloud/);
    assert.match(prose, /app-specific password/);
    assert.match(md, /`caldav\.icloud\.com`/);
    assert.match(md, /`pNN-caldav\.icloud\.com`/);
    assert.match(prose, /also grants access to iCloud Mail and Contacts/);
    assert.match(prose, /Keychain or Keystore/);
    assert.match(prose, /Disconnect/);
    assert.match(md, /account\.apple\.com/);
    assert.doesNotMatch(prose, /Photos Picker|Microsoft Graph|OneDrive|Limited Use/);
  });

  it('links the privacy policy from the shared site footer used on the homepage', () => {
    const footer = readFileSync(footerPath, 'utf8');
    assert.match(footer, /href=["']\/docs\/privacy\/["']/);
    assert.match(footer, /Privacy policy/);
  });
});
