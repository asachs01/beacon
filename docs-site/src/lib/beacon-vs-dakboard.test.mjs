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

const LEAKED_PHRASES = [
  'Competitor facts',
  'Every competitor claim',
  'Claims that could not be verified',
  'America/New_York',
  'Capacitor',
  'localStorage',
  'IndexedDB',
  'websocket',
  'TestFlight',
  '#382',
  'HA_URL',
  'HA_TOKEN',
  'turnkey',
  'First-class',
];

describe('Beacon vs DAKboard guide', () => {
  it('cites dakboard.com sources and warns that uninstall can erase data without a backup', () => {
    const source = readFileSync(guidePath, 'utf8');

    assert.match(source, /https:\/\/dakboard\.com\/pricing/);
    assert.match(source, /https:\/\/dakboard\.com\/c\/family\//);
    assert.match(source, /uninstall/i);
    assert.match(source, /backup/i);
  });

  it('avoids internal and prompt-leaked wording', () => {
    const source = readFileSync(guidePath, 'utf8');

    for (const phrase of LEAKED_PHRASES) {
      assert.equal(
        source.includes(phrase),
        false,
        `guide should not contain "${phrase}"`,
      );
    }
  });
});
