import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { absoluteUrl, SITE_URL } from '../site.config.mjs';
import { markdownLinkHeader } from '../src/lib/markdown-paths.mjs';
import { onRequest } from './_middleware.js';

const apex = new URL(SITE_URL);

function requestContext({
  pathname = '/',
  search = '',
  host = apex.host,
  accept,
  method = 'GET',
  assets = {},
  nextResponse,
}) {
  const url = `${apex.protocol}//${host}${pathname}${search}`;
  const headers = {};
  if (accept) headers.Accept = accept;
  let nextCalled = false;
  const context = {
    request: new Request(url, { method, headers }),
    env: {
      ASSETS: {
        fetch: async (assetRequest) => {
          const assetUrl =
            assetRequest instanceof URL
              ? assetRequest
              : new URL(typeof assetRequest === 'string' ? assetRequest : assetRequest.url);
          if (Object.hasOwn(assets, assetUrl.pathname)) {
            return new Response(assets[assetUrl.pathname], {
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            });
          }
          return new Response('missing', { status: 404 });
        },
      },
    },
    next: async () => {
      nextCalled = true;
      if (nextResponse) return nextResponse;
      return new Response('<html><body>page</body></html>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  };
  return {
    context,
    calledNext: () => nextCalled,
  };
}

const browserAccept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

describe('docs middleware', () => {
  it('redirects www to the apex before content negotiation', async () => {
    const { context, calledNext } = requestContext({
      pathname: '/docs/features/calendar/',
      search: '?q=1',
      host: `www.${apex.host}`,
      accept: 'text/markdown',
    });
    const response = await onRequest(context);
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), `${SITE_URL}/docs/features/calendar/?q=1`);
    assert.equal(calledNext(), false);
  });

  it('keeps exact and legacy redirects, including the query string', async () => {
    const exact = requestContext({ pathname: '/docs/calendar/', search: '?from=old', accept: 'text/markdown' });
    const exactResponse = await onRequest(exact.context);
    assert.equal(exactResponse.status, 301);
    assert.equal(exactResponse.headers.get('location'), `${SITE_URL}/docs/features/calendar/?from=old`);
    assert.equal(exact.calledNext(), false);

    const legacy = requestContext({ pathname: '/features/chores/', accept: 'text/markdown' });
    const legacyResponse = await onRequest(legacy.context);
    assert.equal(legacyResponse.status, 301);
    assert.equal(legacyResponse.headers.get('location'), `${SITE_URL}/docs/features/chores/`);
    assert.equal(legacy.calledNext(), false);
  });

  it('serves the custom 404 without negotiating markdown', async () => {
    const { context } = requestContext({
      pathname: '/404',
      accept: 'text/markdown',
      assets: { '/404': '<html>missing</html>' },
    });
    const response = await onRequest(context);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), '<html>missing</html>');
    assert.equal(response.headers.get('content-type')?.includes('text/markdown'), false);
    assert.equal(response.headers.get('location'), null);
  });

  it('returns html for browsers and adds the markdown alternate', async () => {
    const { context } = requestContext({
      pathname: '/docs/getting-started/install-with-ai-assistant/',
      accept: browserAccept,
      assets: { '/docs/getting-started/install-with-ai-assistant.md': '# Install\n' },
    });
    const response = await onRequest(context);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '<html><body>page</body></html>');
    assert.match(response.headers.get('content-type') || '', /text\/html/);
    assert.match(response.headers.get('vary') || '', /accept/i);
    assert.equal(
      response.headers.get('link'),
      markdownLinkHeader('/docs/getting-started/install-with-ai-assistant.md'),
    );
  });

  it('serves markdown when Accept prefers it', async () => {
    const { context } = requestContext({
      pathname: '/docs/features/calendar/',
      accept: 'text/markdown, text/html;q=0.9',
      assets: { '/docs/features/calendar.md': '# Calendar\n' },
    });
    const response = await onRequest(context);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '# Calendar\n');
    assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8');
    assert.match(response.headers.get('vary') || '', /accept/i);
    assert.equal(response.headers.get('link'), `<${absoluteUrl('/docs/features/calendar.md')}>; rel="alternate"; type="text/markdown"`);
  });

  it('keeps html when markdown and html are equally preferred', async () => {
    const { context } = requestContext({
      pathname: '/',
      accept: 'text/markdown, text/html',
      assets: { '/index.md': '# Home\n' },
    });
    const response = await onRequest(context);
    assert.match(await response.text(), /<html>/);
    assert.match(response.headers.get('content-type') || '', /text\/html/);
  });

  it('falls back to html when the markdown asset is missing', async () => {
    const { context } = requestContext({
      pathname: '/docs/features/calendar/',
      accept: 'text/markdown',
    });
    const response = await onRequest(context);
    assert.equal(await response.text(), '<html><body>page</body></html>');
    assert.match(response.headers.get('content-type') || '', /text\/html/);
  });

  it('does not replace a redirect from the next handler', async () => {
    const nextResponse = Response.redirect(`${SITE_URL}/docs/features/calendar/`, 308);
    const { context } = requestContext({
      pathname: '/docs/features/calendar',
      accept: 'text/markdown',
      nextResponse,
      assets: { '/docs/features/calendar.md': '# Calendar\n' },
    });
    const response = await onRequest(context);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), `${SITE_URL}/docs/features/calendar/`);
  });

  it('serves a direct markdown URL as text/markdown', async () => {
    const { context } = requestContext({
      pathname: '/index.md',
      accept: browserAccept,
      nextResponse: new Response('# Home\n', { headers: { 'Content-Type': 'text/plain' } }),
    });
    const response = await onRequest(context);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '# Home\n');
    assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8');
    assert.equal(response.headers.get('link'), markdownLinkHeader('/index.md'));
  });

  it('does not redirect /docs/llms.txt', async () => {
    const { context, calledNext } = requestContext({
      pathname: '/docs/llms.txt',
      accept: 'text/markdown',
      nextResponse: new Response('index', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }),
    });
    const response = await onRequest(context);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'index');
    assert.equal(calledNext(), true);
    assert.equal(response.headers.get('location'), null);
  });
});
