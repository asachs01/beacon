/**
 * Regression: the on-device setup guide must keep the uninstall / clear-storage
 * backup warning for parents whose tablet holds the only copy of family data.
 *
 *   node --test src/lib/on-device-guide.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { stripMarkdownNonProse } from './docs-pages-deslop.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const guidePath = path.resolve(here, '../content/docs/getting-started/on-device.mdx');

describe('on-device setup guide', () => {
  it('keeps a prominent uninstall / clear-storage backup warning', () => {
    const md = readFileSync(guidePath, 'utf8');
    const prose = stripMarkdownNonProse(md);

    assert.match(md, /:::caution\[This tablet holds the only copy of your family's data\]/);
    assert.match(prose, /Uninstalling the app erases that data/i);
    assert.match(prose, /Clearing the app's storage or data/i);
    assert.match(prose, /Export backup \(JSON\)/);
    assert.match(prose, /Do not count on an OS backup to restore your Beacon household/i);
  });

  it('documents device calendars with exact Settings labels and edit limits', () => {
    const md = readFileSync(guidePath, 'utf8');
    const prose = stripMarkdownNonProse(md);
    const section4a = md.match(/## 4a\. Calendars already on this device[\s\S]*?(?=\n## )/)?.[0] ?? '';

    assert.match(md, /^## 4a\. Calendars already on this device$/m);
    assert.match(prose, /Calendars on this device/);
    assert.match(prose, /Use device calendars/);
    assert.match(prose, /not on app launch/);
    assert.match(prose, /Turn off device calendars/);
    assert.match(prose, /can add, edit and delete events/);
    assert.match(prose, /Beacon doesn't upload these events or copy them into backups/);
    assert.match(prose, /device may sync changes/);
    assert.match(prose, /Deleting a one-time device event asks you to confirm first/);
    assert.match(prose, /Confirm delete/);
    assert.match(prose, /does not move device events between calendars/);
    assert.match(prose, /drop guests and reminders/);
    assert.match(prose, /device-calendar preferences/);
    assert.doesNotMatch(section4a, /stay on the device|stay in the device calendar store/i);
    assert.doesNotMatch(md, /OS calendar APIs/);
    assert.doesNotMatch(md, /event payloads/);
    assert.doesNotMatch(prose, /Device calendar events themselves stay/i);
    assert.doesNotMatch(prose, /Events stay in the device calendar app/i);
  });

  it('documents iCloud Calendar sign-in and app-specific password warning', () => {
    const md = readFileSync(guidePath, 'utf8');
    const prose = stripMarkdownNonProse(md);
    const section4b = md.match(/## 4b\. Sign in to iCloud Calendar[\s\S]*?(?=\n## )/)?.[0] ?? '';

    assert.match(md, /^## 4b\. Sign in to iCloud Calendar$/m);
    assert.match(prose, /Connect iCloud/);
    assert.match(prose, /app-specific password/);
    assert.match(prose, /also grants access to iCloud Mail and Contacts/);
    assert.match(prose, /Disconnect/);
    assert.match(md, /`caldav\.icloud\.com`/);
    assert.match(md, /`pNN-caldav\.icloud\.com`/);
    assert.match(prose, /Keychain \/ Keystore/);

    // Edits saved to iCloud; memory-only events; no "doesn't upload" for iCloud.
    assert.match(section4b, /Edits you make in Beacon are saved to iCloud/);
    assert.match(section4b, /Events are held in memory for display/);
    assert.doesNotMatch(section4b, /doesn't upload these events or copy them into backups/);

    // Distinguish Beacon JSON export from Android system backup; only password for system exclusion.
    assert.match(section4b, /Export backup \(JSON\)/);
    assert.match(section4b, /Android cloud backup \/ device transfer leave out the Keystore copy of the password/);
    assert.match(section4b, /that path is separate from Beacon's JSON export/);
    assert.match(section4b, /does not include the iCloud connection/);
    assert.doesNotMatch(section4b, /can keep which calendars you selected/);
    assert.doesNotMatch(section4b, /email and .*password.*left out of backups/);
    assert.doesNotMatch(section4b, /password stays in the device Keychain \/ Keystore and is left out of backups/);

    // Disconnect clears this device; revoke at Apple Account.
    assert.match(section4b, /delete Beacon's iCloud copy on this device/);
    assert.match(section4b, /revoking the password itself is done in your Apple Account/);

    assert.match(section4b, /Confirm delete/);
    assert.match(section4b, /does not move signed-in events between calendars/);
  });
});
