import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const guidePath = path.resolve(
  here,
  '../content/docs/guides/beacon-vs-dakboard.mdx',
);

describe('Beacon vs DAKboard guide', () => {
  it('cites dakboard.com sources and states on-device data is lost on uninstall without a backup', () => {
    const source = readFileSync(guidePath, 'utf8');

    assert.match(source, /https:\/\/dakboard\.com\/pricing/);
    assert.match(source, /https:\/\/dakboard\.com\/c\/family\//);
    assert.match(
      source,
      /uninstalling the app[^\n]*erases on-device data[^\n]*backup/i,
    );
  });
});
