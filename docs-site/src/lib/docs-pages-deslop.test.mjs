import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditDocsPagesDeslop,
  findBareSkylight,
  findEmDashes,
  findPipeSeparators,
  findProseViolations,
  stripMarkdownNonProse,
  visibleHtmlText,
} from './docs-pages-deslop.mjs';

describe('docs pages deslop: current site', () => {
  it('passes for the docs chrome (source and built pages when dist exists)', () => {
    assert.deepEqual(auditDocsPagesDeslop(), []);
  });
});

describe('bare "Skylight" rule', () => {
  it('flags bare product mentions in prose', () => {
    for (const text of [
      'Who should buy Skylight',
      "Skylight's help center says",
      'A dedicated Skylight display',
      'Free Skylight alternative',
      'Is Beacon a Skylight alternative?',
    ]) {
      assert.equal(findBareSkylight(text).length, 1, text);
    }
  });

  it('does not flag "Skylight Calendar", URLs, code, or the theme name', () => {
    for (const text of [
      'Beacon vs Skylight Calendar',
      'A free Skylight Calendar alternative',
      'Choose from Skylight (default light), Beacon Dark',
      'switches between Skylight (light) and Beacon Dark',
      'switches between Skylight (day) and Beacon Dark (night)',
      'with the Skylight theme',
      'Is the "Skylight" theme the Skylight Calendar product?',
    ]) {
      assert.equal(findBareSkylight(text).length, 0, text);
    }
    const md = [
      'See [the cost page](https://skylight.zendesk.com/hc/en-us/articles/1-What-does-a-Skylight-Calendar-cost).',
      'Plain URL https://example.com/Skylight/page stays.',
      'Set the theme to `Skylight` in code.',
      '```',
      'skylight.ts  # Skylight theme definition',
      '```',
    ].join('\n');
    assert.equal(findBareSkylight(stripMarkdownNonProse(md)).length, 0);
    const html = '<p>Skylight Calendar</p><pre><code>Skylight</code></pre><code>Skylight</code>';
    assert.equal(findBareSkylight(visibleHtmlText(html)).length, 0);
  });
});

describe('other prose rules', () => {
  it('flags the word "vulnerability", sparkle icons, and middle-dot separators', () => {
    assert.equal(findProseViolations('See the security vulnerability note', 'x').length, 1);
    assert.equal(findProseViolations('✨ New', 'x').length, 1);
    assert.equal(findProseViolations('Free · Open source', 'x').length, 1);
  });

  it('does not flag ordinary words or punctuation', () => {
    assert.equal(findProseViolations('Tapping plays a short sparkle.', 'x').length, 0);
    assert.equal(findProseViolations('Beacon — a family dashboard, 1.05 and 2.01.', 'x').length, 0);
    assert.equal(findProseViolations('The private key file and Private DNS setting.', 'x').length, 0);
  });

  it('flags zero-padded numbering only at a heading or list start', () => {
    assert.equal(findProseViolations('## 01 Install', 'x', { markdown: true }).length, 1);
    assert.equal(findProseViolations('- 02. Pair', 'x', { markdown: true }).length, 1);
    assert.equal(findProseViolations('Updated in 1.05 and 2.01.', 'x', { markdown: true }).length, 0);
    assert.equal(findProseViolations('## 1. Install', 'x', { markdown: true }).length, 0);
    assert.equal(findProseViolations('Version 01 is odd but inline 01 text', 'x', { markdown: true }).length, 0);
  });

  it('flags pipe separators in prose but not in tables or code', () => {
    const t = '`';
    assert.equal(findPipeSeparators('**Media**: ' + t + 'play' + t + ' | ' + t + 'pause' + t, 'x').length, 1);
    assert.equal(findPipeSeparators('| Option | Type |\n|---|---|\n| a | b |', 'x').length, 0);
    assert.equal(findPipeSeparators(t + 'a | b' + t, 'x').length, 0);
    assert.equal(findPipeSeparators(t + t + t + "ts\ntype S = 'a' | 'b';\n" + t + t + t, 'x').length, 0);
  });
});

describe('em dash rule', () => {
  it('flags an em dash in a frontmatter title or description', () => {
    const desc = ['---', 'title: Welcome', 'description: Beacon \u2014 your family dashboard', '---', '', 'Body text.'].join('\n');
    assert.equal(findEmDashes(desc, 'x').length, 1);
    const title = ['---', 'title: Beacon \u2014 Welcome', 'description: A family dashboard.', '---', '', 'Body text.'].join('\n');
    assert.equal(findEmDashes(title, 'x').length, 1);
  });

  it('does not flag a frontmatter title or description without an em dash', () => {
    const fm = ['---', 'title: Welcome', 'description: Beacon, your family dashboard.', '---', '', 'Body text.'].join('\n');
    assert.equal(findEmDashes(fm, 'x').length, 0);
  });

  it('flags an em dash in docs prose', () => {
    assert.equal(findEmDashes('Beacon is a family dashboard \u2014 open source.', 'x').length, 1);
    assert.equal(findEmDashes('## Replace a setup \u2014 about 10 minutes', 'x').length, 1);
  });

  it('does not flag an em dash in a code block, inline code, a URL, or a non-title frontmatter field', () => {
    const fence = ['```', 'status \u2014 ok', '```'].join('\n');
    assert.equal(findEmDashes(fence, 'x').length, 0);
    assert.equal(findEmDashes('Use the `a \u2014 b` token.', 'x').length, 0);
    assert.equal(findEmDashes('See https://example.com/a\u2014b for details.', 'x').length, 0);
    const fm = ['---', 'title: Welcome', 'sidebar:', '  label: Beacon \u2014 docs', '---', '', 'Body text without a dash.'].join('\n');
    assert.equal(findEmDashes(fm, 'x').length, 0);
    assert.equal(findEmDashes('A comma, a colon: and parentheses (like this).', 'x').length, 0);
  });
});
