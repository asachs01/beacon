/** Copy for the marketing home page. The HTML page and /index.md both read this. */
export const homePage = {
  title: 'Beacon — family wall calendar',
  description:
    'Free, MIT-licensed family wall calendar. A Skylight Calendar alternative that runs on an Android tablet with no server, or as a Home Assistant add-on or Docker container in any tablet browser.',
  h1: 'Beacon',
  lede: 'A free, MIT-licensed Skylight Calendar alternative. Run on an Android tablet with no server, or install as a Home Assistant add-on or Docker container and open it in any tablet browser.',
  primaryHref: '/docs/getting-started/installation/',
  primaryLabel: 'Install Beacon',
  secondaryHref: '/docs/getting-started/skylight-alternative/',
  secondaryLabel: 'Compare with Skylight Calendar',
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
  reasonsHeading: 'Compared with Skylight Calendar',
  reasons: [
    {
      title: 'No yearly subscription',
      description:
        'Shared calendar, chores, meal planner, Magic Import, and photo screensaver are included.',
    },
    {
      title: 'Use a screen you already own',
      description:
        'Install the Android app from GitHub releases and run it on a tablet alone (no server), or open Beacon in any tablet browser with your Home Assistant add-on or Docker install. Not on Google Play yet.',
    },
    {
      title: 'Works with Home Assistant',
      description:
        'Uses your Home Assistant calendars, to-do lists, AnyList, Mealie, Grocy, weather, media players, and read-only home sensors. On-device mode skips Home Assistant and uses calendar links plus Open-Meteo weather instead.',
    },
  ],
  capabilitiesHeading: 'What Beacon includes',
  capabilities: [
    {
      title: 'Shared calendar and Magic Import',
      description:
        'Week and month views for the household. Paste school emails, photos, or PDFs and Magic Import turns them into events.',
    },
    {
      title: 'Chores, streaks, and Kid Display',
      description:
        'Assign chores, track streaks, and run a rewards leaderboard. PIN-locked Kid Display includes a built-in screensaver.',
    },
    {
      title: 'Meal planner and grocery lists',
      description:
        'Plan the week on a meal grid, pull recipes, and sync lists with Home Assistant, AnyList, Mealie, or Grocy.',
    },
    {
      title: 'Photo frame, night mode, and guest mode',
      description:
        'Up to 1,000 photos from a Home Assistant media folder, a scheduled dim overlay at night, and a Guest PIN for visitors.',
    },
    {
      title: 'Calls and Pop In',
      description:
        'Screen-to-screen LAN calls between paired Beacon displays for quick check-ins without picking up a phone.',
    },
    {
      title: 'Themes, fonts, and languages',
      description:
        'Eight-plus themes, Atkinson Hyperlegible and custom .woff2 fonts, and nine languages for the household.',
    },
  ],
  setupHeading: 'Setup',
  setupSteps: [
    {
      step: 1,
      title: 'Install',
      description: 'Install the Android app for on-device use, or install the Home Assistant add-on or Docker container.',
    },
    {
      step: 2,
      title: 'Connect',
      description: 'Add family members and calendars (calendar links on-device, or Home Assistant calendars with a server).',
    },
    {
      step: 3,
      title: 'Mount',
      description: 'Mount any tablet in kiosk mode with a browser or the Android app.',
    },
  ],
  docsHeading: 'Documentation',
  docLinks: [
    {
      title: 'Installation',
      description: 'Install Beacon and connect your calendar.',
      href: '/docs/getting-started/installation/',
    },
    {
      title: 'Compare Beacon',
      description: 'How Beacon compares with Skylight Calendar, Hearth Display, and DAKboard.',
      href: '/docs/getting-started/compare/',
    },
    {
      title: 'Wall tablet guide',
      description: 'Pick a tablet, mount it, and run Beacon as a family wall calendar.',
      href: '/docs/guides/wall-tablet-family-calendar/',
    },
    {
      title: 'Meta Portal guide',
      description: 'Put Beacon on a Meta Portal as a dedicated wall display.',
      href: '/docs/getting-started/portal/',
    },
    {
      title: 'Install with an AI assistant',
      description: 'Hand an AI agent the install guide and walk through setup together.',
      href: '/docs/getting-started/install-with-ai-assistant/',
    },
    {
      title: 'FAQ',
      description: 'Common questions about install, hardware, and day-to-day use.',
      href: '/docs/reference/faq/',
    },
  ],
  ctaTitle: 'Install Beacon',
  ctaBody: 'Android APK on-device, Home Assistant add-on, or Docker. MIT licensed.',
  ctaSecondaryHref: 'https://github.com/asachs01/beacon',
  ctaSecondaryLabel: 'View on GitHub',
};
