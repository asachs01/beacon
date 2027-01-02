# AGENTS.md

Instructions for coding agents (Codex, Cursor, Claude Code and others) working in this repo. Setting Beacon up for a family is a different job: see the docs below.

## Project

Beacon is an open-source family dashboard for wall-mounted displays and a self-hosted alternative to Skylight Calendar. It is a React 19 + TypeScript + Vite SPA served by a Node server (`server.cjs`). It ships as a Home Assistant add-on with ingress support, as a standalone Docker image, and as Capacitor builds for Android and iOS.

- [CLAUDE.md](CLAUDE.md) is the authoritative engineering guide: add-on layout, Home Assistant auth, the release pipeline. Read it before changing code.
- [CONTRIBUTING.md](CONTRIBUTING.md) covers the contributor workflow, code style, and the docs-site checks.

## Repo map

- `src/` is the app. UI strings live in `src/i18n/translations/<lang>.ts`.
- `lib/`, `server.cjs`, `mcp-server.cjs` are the server, shared modules, and MCP server.
- `claude-plugin/` holds the plugin skills and slash commands (the only source).
- `beacon/` is the Home Assistant add-on build context. `beacon/config.yaml` is the only add-on manifest.
- `docs-site/` is the Astro docs site published at https://beaconfamily.app.
- `android/`, `ios/`, `capacitor.config.ts` are the native shells.
- `scripts/` holds the CI checks, release, and generator scripts. `.github/workflows/` holds CI, Release, and the docs deploy.

## Commands

From the repo root (Node 22 in CI):

```bash
npm ci                             # install
npm run dev                        # dev server on http://localhost:3000
npx tsc --noEmit                   # type check (same as make typecheck)
npm test                           # vitest; some tests need: npx playwright install chromium
npm run build                      # tsc && vite build -> dist/
bash scripts/check-beacon-sync.sh  # root <-> beacon/ sync check
node scripts/generate-settings-reference.mjs --check
```

No linter is configured yet (`make lint` only prints a notice).

From `docs-site/`:

```bash
npm ci
npm test
npm run build            # prebuild also regenerates reference/settings.md
npm run check:urls
npm run check:markdown   # every page needs a .md twin listed in llms.txt
```

The docs build rewrites tracked files under `docs-site/.astro/`. Revert them before committing: `git checkout -- docs-site/.astro`.

## Add-on sync (root <-> beacon/)

After any source change, sync the add-on copy as CLAUDE.md says:

```bash
rsync -av --delete src/ beacon/src/
rsync -av --delete lib/ beacon/lib/
rsync -av --delete claude-plugin/ beacon/claude-plugin/
cp Dockerfile run.sh CHANGELOG.md mcp-server.cjs beacon/
```

CI's sync check also requires `server.cjs` to match `beacon/server.cjs`, and new root runtime dependencies to be added to `beacon/package.json` with the same version. `custom_intents/` and `custom_sentences/` sync the other way, from `beacon/` to the root. Never add a second add-on `config.yaml`.

## Conventions

- Conventional Commits drive semantic-release: `fix:` makes a patch release, `feat:` a minor release, `BREAKING CHANGE:` a major release. Docs-only PRs use `docs:`, CI-only changes use `ci:`, and `chore:`, `refactor:`, `test:` are also used. `release:` commits come from the release bot.
- Don't hand-edit generated docs output. `llms.txt`, `llms-full.txt` (also served under `/docs/`), and each page's `.md` twin are rendered at build time from `docs-site/src/content/docs/` by `docs-site/src/pages/*.txt.ts` and `*.md.ts`. To change the llms intro or footer, edit `docs-site/llms/preamble.txt` or `footer.txt`.
- `docs-site/src/content/docs/reference/settings.md` is generated. Change the source and run `npm run docs:settings`.
- A new UI string goes into `en.ts` and into every other language file. Each one is typed `Record<TranslationKey, string>`, so a missing key fails the type check.

## Verification and tests

- Before opening or merging a PR, run `make lint`, `npx tsc --noEmit`, `npm test`, and `bash scripts/check-beacon-sync.sh` in your own environment. Fix what fails and rerun. Paste the final output in the PR. If anything is red, don't merge. These local checks are in addition to CI, which stays on.
- Never edit, skip, or delete a test just to make it pass. If you think a test is wrong, explain why in the PR and get approval before changing it.
- When an agent makes a mistake, don't just re-prompt it. Turn the mistake into a lint rule, a type, or a test that fails if it happens again. The error message should say how to fix the root cause.

Source: Lauren Tan on [Syntax episode 1064](https://youtu.be/oUxt3qG3QvE).

## Docs

- Human docs: https://beaconfamily.app/docs/
- For agents helping a family install or use Beacon: https://beaconfamily.app/docs/reference/for-ai-agents/ and https://beaconfamily.app/llms.txt

## Security

Never commit secrets, tokens, API keys, `.env` files, or signing keystores. The add-on's `ha_token` stays server-side; CLAUDE.md explains why.
