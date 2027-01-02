import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  buildBody,
  collectViolations,
  mergeProperties,
  upsertTrackerIssue,
  combinedTrackerPreviousBody,
  trackerProfile,
  violationsFromTraceState,
} from './bombadil-file-issue.mjs';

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

  it('reads Bombadil 0.9 metadata.violations ({ name, violation })', () => {
    const rows = violationsFromTraceState({
      index: 2,
      metadata: {
        violations: [
          { name: 'noRawErrorTextInUi', violation: { Always: { False: true } } },
          { name: 'choresColumnsFit', violation: { Always: { False: true } } },
        ],
      },
    });
    assert.equal(rows.length, 2);
    assert.equal(rows[0].property, 'noRawErrorTextInUi');
    assert.equal(rows[0].stateIndex, 2);
    assert.match(rows[0].detail, /Always/);
    assert.equal(rows[1].property, 'choresColumnsFit');
  });

  it('parses "PropertyName was violated" lines from Bombadil 0.9 logs', () => {
    const logPath = '/tmp/bombadil-file-issue-test.log';
    writeFileSync(logPath, [
      '00:00.000 openWeather()',
      'noRawErrorTextInUi was violated:',
      'choresColumnsFit was violated:',
      '',
    ].join('\n'));
    try {
      const rows = collectViolations({
        tracePath: '/tmp/does-not-exist-bombadil-trace',
        logPath,
      });
      assert.deepEqual(rows.map((r) => r.property).sort(), [
        'choresColumnsFit',
        'noRawErrorTextInUi',
      ]);
    } finally {
      try { unlinkSync(logPath); } catch { /* ignore */ }
    }
  });

  it('uses a separate tracker marker for standalone runs', () => {
    const demo = trackerProfile({ BOMBADIL_TRACKER_KIND: 'demo' });
    const standalone = trackerProfile({ BOMBADIL_TRACKER_KIND: 'standalone' });
    assert.match(demo.marker, /beacon-automated-bombadil -->/);
    assert.match(standalone.marker, /standalone/);
    assert.notEqual(demo.marker, standalone.marker);
    assert.match(standalone.title, /standalone/i);
    const body = buildBody(
      [{ property: 'choresColumnsFit', detail: 'clipped', stateIndex: 1 }],
      {
        GITHUB_REPOSITORY: 'asachs01/beacon',
        GITHUB_RUN_ID: '99',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_SHA: 'abc123',
        BOMBADIL_VIEWPORT: '800x531',
        BOMBADIL_TRACKER_KIND: 'standalone',
      },
    );
    assert.match(body, /beacon-automated-bombadil-standalone/);
    assert.match(body, /bombadil\/standalone\.ts/);
    assert.match(body, /no Home Assistant/);
  });

  describe('upsertTrackerIssue (one open tracker, never a new issue per night)', () => {
    const MARKER = '<!-- beacon-automated-bombadil -->';

    function fakeApi(openIssues, { onCreateAlsoAppear = [] } = {}) {
      const calls = [];
      let issues = [...openIssues];
      let nextNumber = 900;
      const api = async (pathname, { method = 'GET', body } = {}) => {
        calls.push({ method, pathname, body });
        if (method === 'GET') return issues.filter((i) => i.state !== 'closed');
        if (method === 'POST') {
          const created = { number: nextNumber++, body: body.body, state: 'open' };
          issues = [...issues, created, ...onCreateAlsoAppear];
          return created;
        }
        if (method === 'PATCH') {
          const n = Number(pathname.split('/').pop());
          issues = issues.map((i) => (i.number === n ? { ...i, ...body } : i));
          return {};
        }
        throw new Error(`unexpected ${method}`);
      };
      return { api, calls };
    }

    const build = (previous) => `${MARKER}\nbody (previous length ${previous.length})`;

    it('updates the existing open tracker and does not open a new issue', async () => {
      const { api, calls } = fakeApi([{ number: 12, body: `${MARKER}\nold`, state: 'open' }]);
      const result = await upsertTrackerIssue({ api, owner: 'o', repo: 'r', buildIssueBody: build });
      assert.deepEqual(result, { action: 'updated', number: 12 });
      assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
      const patch = calls.find((c) => c.method === 'PATCH');
      assert.equal(patch.pathname, '/repos/o/r/issues/12');
    });

    it('running two nights in a row keeps a single issue', async () => {
      const { api, calls } = fakeApi([]);
      const first = await upsertTrackerIssue({ api, owner: 'o', repo: 'r', buildIssueBody: build });
      const second = await upsertTrackerIssue({ api, owner: 'o', repo: 'r', buildIssueBody: build });
      assert.equal(first.action, 'created');
      assert.deepEqual(second, { action: 'updated', number: first.number });
      assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
    });

    it('ignores open bombadil-labelled issues without the marker and pull requests', async () => {
      const { api, calls } = fakeApi([
        { number: 5, body: 'human-filed bombadil bug', state: 'open' },
        { number: 6, body: MARKER, state: 'open', pull_request: {} },
      ]);
      const result = await upsertTrackerIssue({ api, owner: 'o', repo: 'r', buildIssueBody: build });
      assert.equal(result.action, 'created');
      assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
    });

    it('folds a duplicate from the parallel viewport job into the oldest tracker and closes it', async () => {
      const sibling = { number: 800, body: `${MARKER}\nsibling`, state: 'open' };
      const { api, calls } = fakeApi([], { onCreateAlsoAppear: [sibling] });
      const result = await upsertTrackerIssue({ api, owner: 'o', repo: 'r', buildIssueBody: build });
      assert.deepEqual(result, { action: 'updated', number: 800 });
      const close = calls.find((c) => c.method === 'PATCH' && c.body.state === 'closed');
      assert.equal(close.pathname, '/repos/o/r/issues/900');
    });

    it('closes leftover open trackers and keeps the oldest when updating', async () => {
      const { api, calls } = fakeApi([
        { number: 12, body: `${MARKER}\nold`, state: 'open' },
        { number: 13, body: `${MARKER}\ndupe`, state: 'open' },
      ]);
      const result = await upsertTrackerIssue({ api, owner: 'o', repo: 'r', buildIssueBody: build });
      assert.deepEqual(result, { action: 'updated', number: 12 });
      assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
      const close = calls.find((c) => c.method === 'PATCH' && c.body.state === 'closed');
      assert.equal(close.pathname, '/repos/o/r/issues/13');
    });
  });

  it('combines failing-property sections from duplicate trackers', () => {
    const marker = '<!-- beacon-automated-bombadil -->';
    const a = [
      marker,
      '## Failing properties',
      '',
      '- **`noHorizontalOverflow`**',
      '  - Detail: first',
      '',
      '## Minimal reproduction',
    ].join('\n');
    const b = [
      marker,
      '## Failing properties',
      '',
      '- **`rootIsNeverBlank`**',
      '  - Detail: second',
      '',
      '## Minimal reproduction',
    ].join('\n');
    const combined = combinedTrackerPreviousBody([{ body: a }, { body: b }]);
    assert.match(combined, /noHorizontalOverflow/);
    assert.match(combined, /rootIsNeverBlank/);
  });
});

