// Exact-path 301s for the docs site, applied by functions/_middleware.js.
// Keys are matched exactly (with or without the trailing slash); there are
// no splats, so pages inside a folder are never caught.

const HUB = '/docs/';

export const DOCS_REDIRECTS = {
  // Section folders have no index page of their own; send them to the
  // /docs/ hub (src/pages/docs/index.astro). /docs/ itself is a real page.
  // /docs/getting-started/ was the Installation page before 2026-04-02, so
  // old links there go to Installation instead.
  '/docs/getting-started/': '/docs/getting-started/installation/',
  '/docs/features/': HUB,
  '/docs/customization/': HUB,
  '/docs/guides/': HUB,
  '/docs/reference/': HUB,

  // Pages the old Netlify docs site served at a different path. The flat
  // /docs/<page>/ paths were live from 2026-03-28 until the sidebar
  // reorganization on 2026-04-02 (5fe0261); /blog/ was the first theme's
  // docs index, so it goes to the hub. The old /docs/getting-started/
  // (Installation) is covered above.
  '/blog/': HUB,
  '/docs/welcome/': '/docs/getting-started/welcome/',
  '/docs/walkthrough/': '/docs/getting-started/walkthrough/',
  '/docs/deployment/': '/docs/getting-started/deployment/',
  '/docs/calendar/': '/docs/features/calendar/',
  '/docs/chores/': '/docs/features/chores/',
  '/docs/dashboard/': '/docs/features/dashboard/',
  '/docs/family/': '/docs/features/family/',
  '/docs/grocery/': '/docs/features/grocery/',
  '/docs/music/': '/docs/features/music/',
  '/docs/notifications/': '/docs/features/notifications/',
  '/docs/photos/': '/docs/features/photos/',
  '/docs/screensaver/': '/docs/features/screensaver/',
  '/docs/timer/': '/docs/features/timer/',
  '/docs/configuration/': '/docs/customization/configuration/',
  '/docs/themes/': '/docs/customization/themes/',
  '/docs/ai-integration/': '/docs/reference/ai-integration/',
  '/docs/api-reference/': '/docs/reference/api-reference/',
  '/docs/contributing/': '/docs/reference/contributing/',
  '/docs/faq/': '/docs/reference/faq/',
  // Moved when Appearance merged into Customization (#73). Astro also writes
  // a meta-refresh page here; this makes it a real 301.
  '/docs/appearance/fonts/': '/docs/customization/fonts/',
};

// Top-level folders under src/content/docs/. The old Netlify docs site's
// catch-all sends /<path> to https://beaconfamily.app/<path> without /docs,
// so functions/_middleware.js 301s /<section>/... to /docs/<section>/...
// Keep this in step with the folders in src/content/docs/.
export const DOCS_SECTIONS = ['getting-started', 'features', 'customization', 'guides', 'reference'];
