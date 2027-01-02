# Contributing to Beacon

First off, thank you for considering contributing to Beacon! This is a family-oriented project, and every contribution helps families stay organized without spending a fortune.

## How to Contribute

### Reporting Bugs

Found something broken? Please [open an issue](https://github.com/asachs01/beacon/issues/new?template=bug_report.md) using the bug report template. Include as much detail as you can -- your Home Assistant version, browser, and device type all help narrow things down.

### Suggesting Features

Have an idea that would make Beacon better for your family? [Start a discussion in Ideas](https://github.com/asachs01/beacon/discussions/categories/ideas). We'd love to hear how you use Beacon and what would make it more useful.

### Submitting Changes

1. **Fork** the repository
2. **Create a branch** from `main` for your change (`git checkout -b feature/my-feature`)
3. **Make your changes** (see the style guide below)
4. **Test** your changes locally
5. **Commit** with a clear message (see commit conventions below)
6. **Push** to your fork and open a **Pull Request**

### Using a coding agent?

If you work with a coding agent such as Codex, Cursor or Claude Code, point it at [AGENTS.md](AGENTS.md). It lists the real build, test and sync commands and links to [CLAUDE.md](CLAUDE.md), the engineering guide.

## Development Setup

```bash
git clone https://github.com/YOUR_USERNAME/beacon.git
cd beacon
npm install
npm run dev
```

This starts a development server at [http://localhost:3000](http://localhost:3000). The app will hot-reload as you make changes.

### Building for Production

```bash
npm run build
```

The built files land in the `dist/` directory.

### Bombadil (nightly property-based UI tests)

Nightly, non-blocking Bombadil runs live in `.github/workflows/bombadil.yml` and target the demo build. For local commands, property layout, and how to add specs, see the [Bombadil section in the contributor docs](https://beaconfamily.app/docs/reference/contributing/#bombadil-property-based-ui-testing) (`docs-site/src/content/docs/reference/contributing.mdx`).

### Gated direct calendar providers (native on-device builds)

Direct calendar sign-in (iCloud CalDAV, Google Calendar, Outlook) and cloud photo copy (Google Photos Picker, OneDrive) are **not** advertised in public docs and stay hidden in public Android / web builds unless the matching build flags are set. Contributors can turn providers on locally for native testing:

| Variable | Effect |
|---|---|
| `VITE_DIRECT_ICLOUD` | Set to `true` / `1` / `yes` / `on` to show iCloud CalDAV sign-in. Off when unset. |
| `VITE_GOOGLE_IOS_CLIENT_ID` | Google iOS public OAuth client (`….apps.googleusercontent.com`). Empty hides Google Calendar and Google Photos. |
| `VITE_GOOGLE_ANDROID_CLIENT_ID` | Google Android public OAuth client. Empty hides Google Calendar and Google Photos. |
| `VITE_MICROSOFT_CLIENT_ID` | Microsoft Entra public client. Empty hides Outlook and OneDrive. |

CI wiring today:

- **iOS TestFlight** (`.github/workflows/ios-testflight.yml`, including when `release.yml` calls it) sets `VITE_DIRECT_ICLOUD=true` and passes through the Google / Microsoft client ID variables when present.
- **Public Android** release builds, CI APK builds, the Android on-device E2E APK, and the web app leave `VITE_DIRECT_ICLOUD` unset.
- When every calendar gate is off, the Settings UI hides the whole direct-calendar section and Beacon does no direct-provider refresh or OAuth work. When Google and Microsoft client IDs are both unset, the cloud photo panel is hidden too.

After `npx cap sync`, run `node scripts/apply-google-oauth-schemes.mjs` so the Google reverse-client URL scheme is written into the native projects when a Google client ID is set.

## Docs site URL

The public docs site is built from `docs-site/` and is served at `https://beaconfamily.app`. Its origin is `SITE_URL`, read by `docs-site/site.config.mjs`. When the variable is unset, the build uses `https://beaconfamily.app`. Astro's `site`, canonical links, Open Graph and Twitter URLs, JSON-LD, the sitemap, `robots.txt`, and `llms.txt` / `llms-full.txt` all use that value.

To switch domains:

1. Set `SITE_URL` to the new origin with no trailing slash, for example `https://docs.example.org`.
2. Set the same value as a GitHub repository variable named `SITE_URL` (Settings → Secrets and variables → Actions → Variables). The docs are built and published to Cloudflare Pages by `.github/workflows/deploy-docs-cloudflare.yml`, which passes that variable into the build. Leave it empty to keep the default.
3. When the new domain is permanent, change `DEFAULT_SITE_URL` in `docs-site/site.config.mjs`. That is the only line in the docs site that should contain the host.
4. Keep the product summary in `docs-site/llms/preamble.txt` and the getting-help links in `docs-site/llms/footer.txt`. Write docs links with the `__SITE_URL__` token. The build substitutes `SITE_URL` and appends a page index generated from the content collection. Do not paste the host into those files, and do not hand-maintain the page list.

From `docs-site/`, run `npm test`, then `npm run build`, then `npm run check:urls` and `npm run check:markdown` with the same `SITE_URL` the build used. The URL check fails if canonical links, `og:url`, `og:image`, sitemap entries, `robots.txt`, JSON-LD site URLs, or the llms files disagree with it. The markdown check fails if a page has no `.md` twin or is missing from `llms.txt`.

## Code Style

### TypeScript

- **Strict mode** is enabled -- no `any` types unless truly unavoidable
- Use **functional components** with hooks (no class components)
- Prefer **named exports** over default exports
- Keep components focused -- if it's getting long, break it up

### CSS

- Use **CSS custom properties** (variables) for colors and theming
- Follow the existing theme structure in `src/styles/themes/`
- Support both light and dark modes

### File Organization

```
src/
  api/           # External API integrations (HA, Grocy, AnyList)
  components/    # React components
  hooks/         # Custom React hooks
  styles/        # CSS and theme definitions
  types/         # TypeScript type definitions
```

### General Guidelines

- Keep it simple. Readable code is better than clever code.
- Add types. If you're writing a new component or hook, define its props/return types.
- Don't over-engineer. This is a family calendar, not a spacecraft.

## Commit Conventions

Write clear, descriptive commit messages:

```
feat: add meal plan editing from calendar view
fix: correct timezone offset in weekly calendar
docs: update README with new configuration options
chore: upgrade Vite to v6.1
```

Prefixes:
- `feat:` -- A new feature
- `fix:` -- A bug fix
- `docs:` -- Documentation changes
- `ci:` -- CI and workflow changes only
- `chore:` -- Maintenance (dependencies, build config, etc.)
- `refactor:` -- Code changes that don't add features or fix bugs
- `style:` -- Formatting, missing semicolons, etc.
- `test:` -- Adding or updating tests

Releases are automatic. semantic-release reads the commits merged to `main` with its default rules: `feat:` cuts a minor release, `fix:` and `perf:` cut a patch release, a revert commit cuts a patch release, and a `BREAKING CHANGE:` footer cuts a major release. `docs:`, `ci:`, `chore:`, `refactor:`, `style:` and `test:` don't cut a release on their own. A squash merge can use the PR title as the commit message, so give the PR title one of these prefixes too.

## Issue and PR Templates

Please use the provided templates when opening issues or pull requests. They help keep things organized and make it easier for maintainers to understand and review your contribution.

## Code of Conduct

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating, you agree to uphold a welcoming, respectful environment for everyone.

## Questions?

Not sure about something? Ask in [Discussions Q&A](https://github.com/asachs01/beacon/discussions/categories/q-a). Feature ideas go to [Ideas](https://github.com/asachs01/beacon/discussions/categories/ideas), and you can share photos in [Show your setup](https://github.com/asachs01/beacon/discussions/categories/show-your-setup). Bug reports still go in [GitHub issues](https://github.com/asachs01/beacon/issues/new?template=bug_report.md). There are no dumb questions here.

Thanks again for helping make Beacon better for families everywhere!
