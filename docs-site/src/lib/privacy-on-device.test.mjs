/**
 * Regression: the privacy policy must describe on-device mode and must not
 * claim the app only works with a server. Also covers planned device-calendar
 * and iCloud Calendar disclosures, and a homepage privacy-policy link.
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

  it('covers device calendars and iCloud Calendar in on-device mode', () => {
    const md = readFileSync(privacyPath, 'utf8');
    const prose = stripMarkdownNonProse(md);

    assert.match(prose, /Device calendars/);
    assert.match(prose, /calendars that are already on the tablet or phone/);
    assert.match(prose, /operating system's calendar APIs/);
    assert.match(prose, /iCloud Calendar/);
    assert.match(prose, /app-specific password/);
    assert.match(md, /`caldav\.icloud\.com`/);
    assert.match(prose, /Keychain or Keystore/);
    assert.match(prose, /left out of backups/);
    assert.match(prose, /can also unlock iCloud Mail and Contacts/);
    assert.match(md, /account\.apple\.com/);
    assert.match(md, /\| Calendar \(on-device mode, only when you connect device calendars\) \|/);
    assert.match(prose, /disconnect device calendars or iCloud Calendar/);
    assert.match(md, /\*\*Effective date:\*\* _\(hold draft: set at merge\)_/);
    assert.doesNotMatch(prose, /shared.?album import/i);
    assert.doesNotMatch(prose, /Google Calendar API/);
    assert.doesNotMatch(prose, /Microsoft Graph/);
    assert.doesNotMatch(prose, /OneDrive/);
    assert.doesNotMatch(prose, /Photos Picker/);
  });

  it('links the privacy policy from the shared site footer used on the homepage', () => {
    const footer = readFileSync(footerPath, 'utf8');
    assert.match(footer, /href=["']\/docs\/privacy\/["']/);
    assert.match(footer, /Privacy policy/);
  });
});
