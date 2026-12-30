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
    assert.doesNotMatch(section4a, /OS calendar APIs/);
    assert.doesNotMatch(section4a, /event payloads/);
    assert.doesNotMatch(section4a, /Device calendar events themselves stay/i);
    assert.doesNotMatch(section4a, /Events stay in the device calendar app/i);
    // Gated direct sign-in and cloud photo pickers are not public docs — keep them out of 4a.
    assert.doesNotMatch(section4a, /Connect iCloud|app-specific password|Photos Picker/);
  });

  it('does not document gated direct calendar or cloud photo sign-in', () => {
    const md = readFileSync(guidePath, 'utf8');
    assert.match(md, /^## 4b\. Photos for the frame and screensaver$/m);
    assert.doesNotMatch(md, /Sign in to iCloud|app-specific password|Connect iCloud|Photos Picker|OneDrive/i);
    assert.doesNotMatch(md, /accounts you sign in to/i);
  });
});
