// Cloudflare Pages Function for every docs request.
//
// 1. www.<docs host> -> https://<docs host>, 301, path and query kept.
//    Host-based redirects can't be expressed in _redirects.
// 2. Exact-path 301s (no splats) for section folders that have no page and
//    for old page paths that moved. _redirects is not applied to requests a
//    Function handles, so they live here too.
// 3. /404, /404/ and /404.html serve the custom 404 page with a 404 status
//    instead of a 200 or a 308 bounce.
//
// Pages only picks up functions/ when the deploy runs from docs-site/ (see
// deploy-docs-cloudflare.yml). The host comes from site.config.mjs so the
// host is only defined in one place.
import { SITE_URL } from '../site.config.mjs';
import { DOCS_REDIRECTS } from '../redirects.config.mjs';

const apex = new URL(SITE_URL);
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

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === `www.${apex.hostname}`) {
    url.hostname = apex.hostname;
    url.protocol = apex.protocol;
    url.port = apex.port;
    return Response.redirect(url.toString(), 301);
  }

  const target = redirectTarget(url.pathname);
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

  return context.next();
}
