import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stripLeadingReleaseHeading, stripLeadingReleaseHeadingMarkdown } from './whats-new-heading.mjs';

describe('stripLeadingReleaseHeading (rendered notes)', () => {
  it('drops a leading version heading from GitHub release notes', () => {
    const html = '<h1><a href="https://example.com/compare/v1.79.0...v1.80.0">1.80.0</a> (2026-12-28)</h1>\n<h3>Features</h3>\n<ul><li>x</li></ul>\n';
    assert.equal(stripLeadingReleaseHeading(html), '<h3>Features</h3>\n<ul><li>x</li></ul>\n');
  });

  it('drops a leading v-prefixed version heading', () => {
    assert.equal(stripLeadingReleaseHeading('<h2>v1.80.0</h2><p>Notes</p>'), '<p>Notes</p>');
  });

  it('keeps a leading heading that is not a version', () => {
    const html = '<h2>Highlights</h2>\n<p>Notes</p>';
    assert.equal(stripLeadingReleaseHeading(html), html);
    const h1 = '<h1>Upgrade notes</h1><p>Notes</p>';
    assert.equal(stripLeadingReleaseHeading(h1), h1);
  });

  it('keeps notes that do not start with a heading, and later headings', () => {
    const html = '<p>Intro</p>\n<h1>1.80.0 (2026-12-28)</h1>';
    assert.equal(stripLeadingReleaseHeading(html), html);
    const features = '<h3>Features</h3><ul><li>x</li></ul>';
    assert.equal(stripLeadingReleaseHeading(features), features);
  });
});

describe('stripLeadingReleaseHeadingMarkdown (markdown twin)', () => {
  it('drops a leading version heading', () => {
    assert.equal(
      stripLeadingReleaseHeadingMarkdown('# [1.80.0](https://example.com/compare) (2026-12-28)\n\n### Features\n'),
      '### Features\n',
    );
  });

  it('keeps a leading heading that is not a version', () => {
    const md = '## Highlights\n\nNotes\n';
    assert.equal(stripLeadingReleaseHeadingMarkdown(md), md);
  });
});
