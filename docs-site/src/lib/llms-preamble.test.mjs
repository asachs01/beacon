/**
 * Regression: the llms.txt opening summary must mention the no-server Android
 * path and must not claim there is no iOS build. llms-full.txt shares the same
 * preamble, so both stay in sync when this file is correct.
 *
 *   node --test src/lib/llms-preamble.test.mjs
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildLlmsFull, buildLlmsTxt } from './agent-pages.mjs';

const site = 'https://docs.example';

/** Opening blockquote only; ignores the page index below it. */
function summaryBlockquote(llmsText) {
  const lines = [];
  for (const line of llmsText.split('\n')) {
    if (line.startsWith('>')) lines.push(line);
    else if (lines.length > 0) break;
  }
  assert.ok(lines.length > 0, 'llms.txt is missing the opening summary blockquote');
  return lines.map((line) => line.replace(/^>\s?/, '')).join('\n');
}

describe('llms.txt opening summary', () => {
  it('mentions the no-server Android option and no longer says there is no iOS build', () => {
    const index = buildLlmsTxt([], site);
    const full = buildLlmsFull([], site);
    const summary = summaryBlockquote(index);
    const fullSummary = summaryBlockquote(full);

    assert.equal(summary, fullSummary, 'llms.txt and llms-full.txt must share the same summary');

    assert.match(summary, /no server/);
    assert.match(
      summary,
      /\[no server\]\(https:\/\/docs\.example\/docs\/getting-started\/on-device\.md\)/,
    );
    assert.match(summary, /v1\.81\.0/);
    assert.match(summary, /sync between devices/);
    assert.match(summary, /MCP/);
    assert.match(summary, /still need a server/);

    assert.match(summary, /not on the Play Store/);
    assert.match(summary, /iOS app is not publicly available yet/);
    assert.doesNotMatch(summary, /there is no iOS build/i);
  });
});
