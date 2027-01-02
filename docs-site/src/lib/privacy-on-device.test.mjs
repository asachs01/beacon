/**
 * Regression: the privacy policy must describe on-device mode and must not
 * claim the app only works with a server. Covers device calendars, optional
 * Google / Microsoft connections, Google Limited Use, and a homepage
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
    assert.match(prose, /does not include device calendar events/);
    assert.match(prose, /Turn off device calendars/);
    assert.match(md, /\| Calendar \(on-device mode, only after you tap \*\*Use device calendars\*\*\) \|/);
    assert.match(md, /READ_CALENDAR/);
    assert.match(md, /WRITE_CALENDAR/);
    assert.doesNotMatch(md, /OS calendar APIs/);
    assert.doesNotMatch(md, /event payloads/);
    assert.doesNotMatch(deviceBullet, /stay on the device|stay in the device calendar store/i);
    assert.doesNotMatch(prose, /Device calendars stay on the device/i);
    assert.doesNotMatch(prose, /Those events stay in the device calendar store/i);
    assert.doesNotMatch(prose, /app-specific password/);
    assert.doesNotMatch(prose, /caldav\.icloud\.com|iCloud Calendar|Connect iCloud/);
  });

  it('covers Photo Frame system picker copies', () => {
    const md = readFileSync(privacyPath, 'utf8');
    const backups = md.match(/\*\*Backups\.\*\*[^\n]+/)?.[0] ?? '';
    const onDevice = md.match(/## On-device mode[\s\S]*?(?=\n## )/)?.[0] ?? '';
    const intro = onDevice.match(/On the Android and iOS apps[\s\S]*?(?=\n\n)/)?.[0] ?? '';

    assert.match(intro, /Photo Frame & screensaver/);
    assert.match(intro, /system picker/);
    assert.match(intro, /several pictures at once/);
    assert.match(intro, /does not ask for a photo-library permission/);
    assert.match(backups, /Photo Frame \/ screensaver photo copies with their index/);
    assert.doesNotMatch(intro, /Google Photos picker|OneDrive|iCloud Calendar|Connect iCloud|app-specific password/i);
  });

  it('keeps an easy-to-change effective date placeholder', () => {
    const md = readFileSync(privacyPath, 'utf8');
    assert.match(md, /\*\*Effective date:\*\* _TBD \(set on merge\)_/);
    assert.doesNotMatch(md, /\*\*Effective date:\*\* December 30, 2026/);
  });

  it('covers Google Limited Use with Calendar and Photos picker wording', () => {
    const md = readFileSync(privacyPath, 'utf8');
    const prose = stripMarkdownNonProse(md);
    const limited = md.match(/### Google user data \(Limited Use\)[\s\S]*?(?=\n\*\*Backups\.\*\*|\n## )/)?.[0] ?? '';
    const googleCal = md.match(/- \*\*Google Calendar\.\*\*[^\n]+/)?.[0] ?? '';
    const googlePhotos = md.match(/- \*\*Google Photos picker\.\*\*[^\n]+/)?.[0] ?? '';

    assert.match(md, /^### Google user data \(Limited Use\)$/m);
    assert.match(
      limited,
      /Beacon's use and transfer to any other app of information received from Google APIs will adhere to the \[Google API Services User Data Policy\]\(https:\/\/developers\.google\.com\/terms\/api-services-user-data-policy\), including the \[Limited Use\]\(https:\/\/developers\.google\.com\/terms\/api-services-user-data-policy\) requirements\./,
    );
    assert.match(limited, /If you connect a Google account/);
    assert.match(limited, /Calendar events for the calendars you pick/);
    assert.match(limited, /Photos you choose in the Google Photos picker/);
    assert.match(limited, /show them on that family's Beacon display/);
    assert.match(limited, /does not sell this Google user data/);
    assert.match(limited, /does not use it for advertising/);
    assert.match(limited, /myaccount\.google\.com\/permissions/);
    assert.match(limited, /Settings → Integrations/);
    assert.match(googleCal, /If you connect a Google account/);
    assert.match(googlePhotos, /If you connect a Google account/);
    assert.match(prose, /Connecting Google or Microsoft is optional/);
    assert.doesNotMatch(limited, /\u2014/);
    assert.doesNotMatch(prose, /\bvulnerabilit(?:y|ies)\b/i);
  });

  it('covers Outlook and OneDrive with conditional connect wording', () => {
    const md = readFileSync(privacyPath, 'utf8');
    const prose = stripMarkdownNonProse(md);
    const outlook = md.match(/- \*\*Outlook calendar\.\*\*[^\n]+/)?.[0] ?? '';
    const onedrive = md.match(/- \*\*OneDrive\.\*\*[^\n]+/)?.[0] ?? '';
    const backups = md.match(/\*\*Backups\.\*\*[^\n]+/)?.[0] ?? '';

    assert.match(outlook, /If you connect a Microsoft account/);
    assert.match(onedrive, /If you connect a Microsoft account/);
    assert.match(outlook, /Beacon settings/);
    assert.match(onedrive, /Beacon settings/);
    assert.match(backups, /does not include Google Calendar, Outlook, Google Photos or OneDrive connection preferences/);
    assert.match(prose, /Beacon's own backup file, not Android or iOS system backup/);
    assert.doesNotMatch(prose, /app-specific password|caldav\.icloud\.com|iCloud Calendar|Connect iCloud/);
  });

  it('links the privacy policy from the shared site footer used on the homepage', () => {
    const footer = readFileSync(footerPath, 'utf8');
    assert.match(footer, /href=["']\/docs\/privacy\/["']/);
    assert.match(footer, /Privacy policy/);
  });
});
