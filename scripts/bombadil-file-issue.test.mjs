import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildBody, collectViolations, mergeProperties } from './bombadil-file-issue.mjs';

describe('bombadil-file-issue', () => {
  it('dedupes property sections with latest detail winning', () => {
    const previous = [
      '## Failing properties',
      '',
      '- **`noHorizontalOverflow`**',
      '  - Detail: old',
      '',
      '## Minimal reproduction',
    ].join('\n');
    const merged = mergeProperties(previous, [
      { property: 'screensaverReturnsAfterIdle', detail: 'idle', stateIndex: 3 },
      { property: 'noHorizontalOverflow', detail: 'new', stateIndex: 1 },
    ]);
    assert.equal(merged.length, 2);
    assert.match(merged[0], /noHorizontalOverflow/);
    assert.match(merged[0], /new/);
    assert.match(merged[1], /screensaverReturnsAfterIdle/);
  });

  it('builds a tracker body under the GitHub size cap', () => {
    const body = buildBody(
      [{ property: 'noRawErrorTextInUi', detail: 'saw undefined', stateIndex: 2 }],
      {
        GITHUB_REPOSITORY: 'asachs01/beacon',
        GITHUB_RUN_ID: '99',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_SHA: 'abc123',
        BOMBADIL_VIEWPORT: '1280x800',
      },
    );
    assert.match(body, /<!-- beacon-automated-bombadil -->/);
    assert.match(body, /noRawErrorTextInUi/);
    assert.match(body, /--reproduce=/);
    assert.ok(body.length < 60_000);
  });

  it('returns no violations when trace and log are missing', () => {
    assert.deepEqual(collectViolations({
      tracePath: '/tmp/does-not-exist-bombadil-trace',
      logPath: '/tmp/does-not-exist-bombadil-log',
    }), []);
  });
});
