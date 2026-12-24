/** Copy for the marketing home page. The HTML page and /index.md both read this. */
export const homePage = {
  title: "Beacon — your family's daily signal",
  description:
    "Free, MIT-licensed family wall calendar. A self-hosted Skylight Calendar alternative that installs as a Home Assistant add-on or Docker container and runs in any tablet browser or as a signed Android APK.",
  brand: 'Beacon',
  h1: "Your family's daily signal.",
  tagline: "Your family's daily signal.",
  lede: 'A free, MIT-licensed, self-hosted Skylight Calendar alternative. Install as a Home Assistant add-on or Docker container, then run it in any tablet browser or on a wall display with the signed Android APK.',
  primaryHref: '/docs/getting-started/installation/',
  primaryLabel: 'Get Started',
  secondaryHref: '/docs/getting-started/skylight-alternative/',
  secondaryLabel: 'Compare with Skylight Calendar',
  proofPoints: [
    'MIT Licensed',
    '$0/year',
    'Home Assistant Add-on & Docker',
    'Any Wall Tablet',
  ],
  showcase: {
    ariaLabel: 'Beacon product screenshots',
    tabs: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        src: '/docs/images/dashboard-desktop.png',
        alt: 'Beacon dashboard on a wall tablet showing today at a glance',
      },
      {
        id: 'calendar',
        label: 'Calendar',
        src: '/docs/images/calendar-desktop.png',
        alt: 'Beacon shared family calendar week view',
      },
      {
        id: 'chores',
        label: 'Chores',
        src: '/docs/images/chores-desktop.png',
        alt: 'Beacon chores view with assignments and streaks',
      },
      {
        id: 'lists',
        label: 'Lists',
        src: '/docs/images/lists-desktop.png',
        alt: 'Beacon grocery and to-do lists',
      },
      {
        id: 'music',
        label: 'Music',
        src: '/docs/images/music-desktop.png',
        alt: 'Beacon music controls for Home Assistant media players',
      },
    ],
  },
  reasonsHeading: 'Why families switch',
  reasonsLede: 'Keep the wall calendar, drop the subscription and the proprietary hardware.',
  reasons: [
    {
      title: 'No $79/year subscription',
      description:
        'Shared calendar, chores, meal planner, Magic Import, and photo screensaver are all included. MIT licensed, $0 forever.',
    },
    {
      title: 'Use a screen you already own',
      description:
        'Run it in any tablet browser, on a Meta Portal, or via the signed Android APK from GitHub releases (not on Google Play yet).',
    },
    {
      title: 'Built for Home Assistant',
      description:
        'Works with your HA calendars, to-do lists, AnyList, Mealie, Grocy, weather, media players, and read-only home sensors.',
    },
  ],
  capabilitiesHeading: 'Everything on the wall',
  capabilitiesLede: 'The features families actually use, shipped and documented.',
  capabilities: [
    {
      title: 'Shared Calendar & Magic Import',
      description:
        'Week and month views for the whole family. Paste school emails, photos, or PDFs and Magic Import turns them into events.',
    },
    {
      title: 'Chores, Streaks & Kid Display',
      description:
        'Assign chores, track streaks, and run a rewards leaderboard. PIN-locked Kid Display includes a built-in screensaver.',
    },
    {
      title: 'Meal Planner & Grocery Lists',
      description:
        'Plan the week on a meal grid, pull recipes, and sync lists with Home Assistant, AnyList, Mealie, or Grocy.',
    },
    {
      title: 'Photo Frame, Night Mode & Guest Mode',
      description:
        'Up to 1,000 photos from an HA media folder (top-level), a scheduled dim overlay at night, and a Guest PIN for visitors.',
    },
    {
      title: 'Calls & Pop In',
      description:
        'Screen-to-screen LAN calls between paired Beacon displays—quick check-ins without pulling out a phone.',
    },
    {
      title: 'Make It Yours',
      description:
        'Eight-plus themes, Atkinson Hyperlegible and custom .woff2 fonts, and nine languages for the whole household.',
    },
  ],
  setupHeading: 'Up on the wall in 10 minutes',
  setupLede: 'Three steps from install to a glanceable family display.',
  setupSteps: [
    {
      step: 1,
      title: 'Install',
      description: 'Install the Home Assistant add-on or Docker container.',
    },
    {
      step: 2,
      title: 'Connect',
      description: 'Connect calendars, lists, and family members.',
    },
    {
      step: 3,
      title: 'Mount',
      description: 'Mount any tablet in kiosk mode—browser or sideloaded Android APK.',
    },
  ],
  docsHeading: 'Docs & comparisons',
  docsLede: 'Setup guides, hardware walkthroughs, and honest comparisons.',
  docLinks: [
    {
      title: 'Getting Started',
      description: 'Install Beacon and connect your calendar in under 10 minutes.',
      href: '/docs/getting-started/installation/',
    },
    {
      title: 'Compare Beacon',
      description: 'How Beacon compares with Skylight Calendar, Hearth Display, and DAKboard.',
      href: '/docs/getting-started/compare/',
    },
    {
      title: 'Wall Tablet Guide',
      description: 'Pick a tablet, mount it, and run Beacon as a family wall calendar.',
      href: '/docs/guides/wall-tablet-family-calendar/',
    },
    {
      title: 'Meta Portal Guide',
      description: 'Put Beacon on a Meta Portal as a dedicated wall display.',
      href: '/docs/getting-started/portal/',
    },
    {
      title: 'Install with an AI Assistant',
      description: 'Hand an AI agent the install guide and walk through setup together.',
      href: '/docs/getting-started/install-with-ai-assistant/',
    },
    {
      title: 'FAQ',
      description: 'Answers to common questions about install, hardware, and day-to-day use.',
      href: '/docs/reference/faq/',
    },
  ],
  ctaTitle: 'Put Beacon on your wall',
  ctaBody:
    'Install Beacon as a Home Assistant add-on or Docker container. Free and open source under the MIT license.',
  ctaSecondaryHref: 'https://github.com/asachs01/beacon',
  ctaSecondaryLabel: 'View on GitHub',
};
