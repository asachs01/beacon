import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertHomeDeslopClean,
  findViolationsInText,
  stripNonVisibleHtml,
} from './home-deslop.mjs';

describe('home deslop helpers', () => {
  it('strips script, style, and code before scanning visible text', () => {
    const html = `
      <html><body>
        <p>Install Beacon</p>
        <script>const x = "secure private encrypted · | 01 Skylight";</script>
        <style>.x { text-transform: uppercase; }</style>
        <code>secure | private</code>
      </body></html>
    `;
    const visible = stripNonVisibleHtml(html);
    assert.match(visible, /Install Beacon/);
    assert.doesNotMatch(visible, /secure/);
    assert.equal(findViolationsInText(visible, 'sample').length, 0);
  });

  it('flags middle-dot separators, zero-padded steps, bare Skylight, and banned words', () => {
    const dirty = 'MIT · Docker 01 Skylight secure private';
    const findings = findViolationsInText(dirty, 'sample');
    assert.ok(findings.some((f) => f.includes('middle-dot')));
    assert.ok(findings.some((f) => f.includes('zero-padded')));
    assert.ok(findings.some((f) => f.includes('bare "Skylight"')));
    assert.ok(findings.some((f) => f.includes('banned marketing word')));
    assert.equal(findViolationsInText('Skylight Calendar alternative', 'ok').length, 0);
    assert.equal(findViolationsInText('https://github.com/asachs01/beacon', 'url').length, 0);
  });
});

describe('home marketing surface', () => {
  it('passes the deslop audit for source (and dist/index.html when built)', () => {
    assert.doesNotThrow(() => assertHomeDeslopClean());
  });
});
