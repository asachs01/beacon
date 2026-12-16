// Cloudflare Pages Function for every docs request.
//
// 1. www.<docs host> -> https://<docs host>, 301, path and query kept.
//    Host-based redirects can't be expressed in _redirects.
// 2. Exact-path 301s (no splats) for section folders that have no page and
//    for old page paths that moved. _redirects is not applied to requests a
//    Function handles, so they live here too.
// 3. Bare old doc paths without the /docs prefix (/<section>/..., and the
//    old flat page paths such as /calendar/) 301 to /docs/<path> in one hop.
//    The old Netlify site redirects /<path> here unchanged, so this fixes
//    those deep links and any cached search results.
// 4. /404, /404/ and /404.html serve the custom 404 page with a 404 status
//    instead of a 200 or a 308 bounce.
// 5. HTML pages that have a Markdown twin negotiate on Accept. When
//    text/markdown is preferred over text/html, the .md file is returned
//    with Vary: Accept. Browsers still get HTML. Direct .md URLs are
//    always Markdown. Redirects above are not rewritten.
//
// Pages only picks up functions/ when the deploy runs from docs-site/ (see
// deploy-docs-cloudflare.yml). The host comes from site.config.mjs so the
// host is only defined in one place.
import { SITE_URL } from '../site.config.mjs';
import { DOCS_REDIRECTS, DOCS_SECTIONS } from '../redirects.config.mjs';
import { markdownLinkHeader, markdownPathForPathname } from '../src/lib/markdown-paths.mjs';
import { appendVary, prefersMarkdown } from '../src/lib/negotiate.mjs';

const apex = new URL(SITE_URL);
const SECTIONS = new Set(DOCS_SECTIONS);
const NOT_FOUND_PATHS = new Set(['/404', '/404/', '/404.html']);

/** Look up an exact redirect, accepting the path with or without its trailing slash. */
export function redirectTarget(pathname) {
  if (Object.hasOwn(DOCS_REDIRECTS, pathname)) return DOCS_REDIRECTS[pathname];
  if (!pathname.endsWith('/')) {
    const withSlash = `${pathname}/`;
    if (Object.hasOwn(DOCS_REDIRECTS, withSlash)) return DOCS_REDIRECTS[withSlash];
  }
  return null;
}

/** Map a bare old doc path (no /docs prefix) to its /docs/ page, or null. */
export function legacyDocsTarget(pathname) {
  if (pathname === '/' || pathname === '/docs' || pathname.startsWith('/docs/')) return null;
  const prefixed = `/docs${pathname}`;
  const moved = redirectTarget(prefixed);
  if (moved) return moved;
  const section = pathname.split('/')[1];
  if (!SECTIONS.has(section)) return null;
  const last = pathname.split('/').pop();
  return prefixed.endsWith('/') || last.includes('.') ? prefixed : `${prefixed}/`;
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === `www.${apex.hostname}`) {
    url.hostname = apex.hostname;
    url.protocol = apex.protocol;
    url.port = apex.port;
    return Response.redirect(url.toString(), 301);
  }

  const target = redirectTarget(url.pathname) ?? legacyDocsTarget(url.pathname);
  if (target) {
    const dest = new URL(target, url);
    dest.search = url.search;
    return Response.redirect(dest.toString(), 301);
  }

  if (NOT_FOUND_PATHS.has(url.pathname)) {
    const page = await context.env.ASSETS.fetch(new URL('/404', url));
    const headers = new Headers(page.headers);
    headers.delete('location');
    return new Response(page.body, { status: 404, headers });
  }

  return negotiateMarkdown(context, url);
}

const MARKDOWN_TYPE = 'text/markdown; charset=utf-8';

function isHtmlResponse(response) {
  if (!response || !response.ok) return false;
  const type = response.headers.get('content-type') || '';
  return type.includes('text/html');
}

/**
 * HTML pages with a Markdown twin negotiate on Accept.
 * Direct `.md` fetches are always Markdown. Redirects and the 404 handler
 * run before this and are left unchanged.
 */
export async function negotiateMarkdown(context, url) {
  const method = context.request.method;
  if (method !== 'GET' && method !== 'HEAD') return context.next();

  if (url.pathname.endsWith('.md')) {
    const response = await context.next();
    if (!response.ok) return response;
    const headers = new Headers(response.headers);
    headers.set('Content-Type', MARKDOWN_TYPE);
    headers.append('Link', markdownLinkHeader(url.pathname));
    return new Response(response.body, { status: response.status, headers });
  }

  const response = await context.next();
  const mdPath = markdownPathForPathname(url.pathname);
  if (!mdPath || !isHtmlResponse(response)) return response;

  const link = markdownLinkHeader(mdPath);
  if (prefersMarkdown(context.request.headers.get('accept'))) {
    const markdown = await fetchMarkdownAsset(context, url, mdPath);
    if (markdown?.ok) {
      const headers = new Headers(markdown.headers);
      headers.set('Content-Type', MARKDOWN_TYPE);
      appendVary(headers, 'Accept');
      headers.append('Link', link);
      return new Response(markdown.body, { status: markdown.status, headers });
    }
  }

  const headers = new Headers(response.headers);
  appendVary(headers, 'Accept');
  headers.append('Link', link);
  return new Response(response.body, { status: response.status, headers });
}

async function fetchMarkdownAsset(context, pageUrl, mdPath) {
  const assets = context.env?.ASSETS;
  if (!assets?.fetch) return null;
  try {
    const assetUrl = new URL(mdPath, pageUrl);
    return await assets.fetch(new Request(assetUrl, { method: context.request.method }));
  } catch {
    return null;
  }
}
