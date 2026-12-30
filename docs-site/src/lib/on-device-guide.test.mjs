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
});
