import { SITE_URL, absoluteUrl } from '../../site.config.mjs';

/**
 * Public Markdown URL for an HTML page.
 * `/` → `/index.md`, `/docs/` → `/docs.md`, `/docs/features/calendar/` → `/docs/features/calendar.md`.
 * Files that already have an extension (assets, `.md`, `.txt`) return null.
 */
export function markdownPathForPathname(pathname) {
  if (!pathname) return null;
  let path = pathname;
  if (path.endsWith('/index.html')) path = `${path.slice(0, -'index.html'.length)}`;
  else if (path.endsWith('.html')) path = path.slice(0, -'.html'.length);

  if (path === '/404' || path === '/404/') return null;
  if (path !== '/' && path.endsWith('/')) path = path.slice(0, -1);
  if (path === '/404') return null;

  const last = path.split('/').pop() || '';
  if (last.includes('.')) return null;
  if (path === '/' || path === '') return '/index.md';
  return `${path}.md`;
}

/** `Link` response header value for a Markdown alternate. */
export function markdownLinkHeader(mdPath, siteUrl = SITE_URL) {
  return `<${absoluteUrl(mdPath, siteUrl)}>; rel="alternate"; type="text/markdown"`;
}
