/** Copy for the marketing home page. The HTML page and /index.md both read this. */
export const homePage = {
  title: "Beacon — your family's daily signal",
  description:
    "Free, MIT-licensed family command center that installs as a Home Assistant add-on and runs in any tablet's browser or as a signed Android app. Docs for setup, calendars, chores, and more.",
  h1: 'Beacon Docs',
  tagline: "Your family's daily signal.",
  lede: "An open-source, self-hosted family dashboard for wall-mounted displays. A free Skylight Calendar alternative that runs in any tablet's browser or as a signed Android app.",
  primaryHref: '/docs/getting-started/installation/',
  primaryLabel: 'Get Started',
  secondaryHref: '/docs/getting-started/welcome/',
  secondaryLabel: 'Read the Docs',
  features: [
    {
      title: 'Weekly Calendar',
      description:
        'Full week view with drag-and-drop rescheduling, recurring events, and multi-calendar support through Home Assistant.',
      icon: '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    },
    {
      title: 'Chores & Leaderboard',
      description:
        'Assign chores with dollar values, track streaks, and motivate the family with a weekly earnings leaderboard.',
      icon: '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/></svg>',
    },
    {
      title: 'Music Controls',
      description:
        'Control any Home Assistant media player with album art, transport controls, volume, and a persistent Now Playing bar.',
      icon: '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3"/></svg>',
    },
    {
      title: 'Photo Frame',
      description: 'Digital photo slideshow with crossfade transitions, clock overlay, and music controls on top.',
      icon: '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>',
    },
  ],
  docsHeading: 'Documentation',
  docsLede: 'Everything you need to set up, configure, and customize Beacon for your family.',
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
      title: 'Calendar',
      description: 'Week view, creating events, recurring events, drag-to-reschedule.',
      href: '/docs/features/calendar/',
    },
    { title: 'FAQ', description: 'Answers to 20+ common questions.', href: '/docs/reference/faq/' },
  ],
  ctaTitle: 'Ready to Build?',
  ctaBody:
    'Install Beacon as a Home Assistant add-on or Docker container. Free and open source under the MIT license.',
  ctaSecondaryHref: 'https://github.com/asachs01/beacon',
  ctaSecondaryLabel: 'View on GitHub',
};
