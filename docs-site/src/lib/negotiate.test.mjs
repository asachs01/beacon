import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { prefersMarkdown } from './negotiate.mjs';
import { markdownPathForPathname } from './markdown-paths.mjs';

describe('prefersMarkdown', () => {
  it('prefers markdown only when it outranks html', () => {
    assert.equal(prefersMarkdown('text/markdown'), true);
    assert.equal(prefersMarkdown('text/markdown;charset=utf-8'), true);
    assert.equal(prefersMarkdown('text/markdown, text/html;q=0.9'), true);
    assert.equal(prefersMarkdown('text/markdown, */*'), true);
    assert.equal(prefersMarkdown('text/html'), false);
    assert.equal(prefersMarkdown('text/markdown, text/html'), false);
    assert.equal(prefersMarkdown('text/html, text/markdown;q=0.9'), false);
    assert.equal(prefersMarkdown('*/*'), false);
    assert.equal(prefersMarkdown('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'), false);
    assert.equal(prefersMarkdown('text/markdown;q=0'), false);
    assert.equal(prefersMarkdown(''), false);
    assert.equal(prefersMarkdown(null), false);
  });
});

describe('markdownPathForPathname', () => {
  it('maps html pages to their markdown twins', () => {
    assert.equal(markdownPathForPathname('/'), '/index.md');
    assert.equal(markdownPathForPathname('/index.html'), '/index.md');
    assert.equal(markdownPathForPathname('/docs/'), '/docs.md');
    assert.equal(markdownPathForPathname('/docs/index.html'), '/docs.md');
    assert.equal(markdownPathForPathname('/docs/features/calendar/'), '/docs/features/calendar.md');
    assert.equal(markdownPathForPathname('/docs/features/calendar'), '/docs/features/calendar.md');
    assert.equal(
      markdownPathForPathname('/docs/getting-started/install-with-ai-assistant/'),
      '/docs/getting-started/install-with-ai-assistant.md',
    );
    assert.equal(markdownPathForPathname('/whats-new/'), '/whats-new.md');
    assert.equal(markdownPathForPathname('/404'), null);
    assert.equal(markdownPathForPathname('/404/'), null);
    assert.equal(markdownPathForPathname('/llms.txt'), null);
    assert.equal(markdownPathForPathname('/docs/llms.txt'), null);
    assert.equal(markdownPathForPathname('/docs/llms-full.txt'), null);
    assert.equal(markdownPathForPathname('/docs/features/calendar.md'), null);
    assert.equal(markdownPathForPathname('/favicon.svg'), null);
  });
});
