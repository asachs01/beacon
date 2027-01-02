/**
 * Create or update a single GitHub tracking issue for Bombadil failures.
 *
 * Dedupes on the HTML marker + `bombadil` label (one open tracking issue).
 * Lists failing properties with a short summary and reproduce steps.
 * Confirmed product bugs are filed separately as `bug` issues by a human /
 * follow-up — this script only maintains the nightly tracker.
 *
 * Env:
 *   GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_SERVER_URL, GITHUB_SHA
 *   BOMBADIL_VIEWPORT — matrix id, e.g. 1280x800
 *   BOMBADIL_TRACE — path to the bombadil trace file
 *   BOMBADIL_LOG — optional path to captured bombadil stdout/stderr
 *   BOMBADIL_BIN — optional bombadil executable for `trace --json`
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEMO_MARKER = '<!-- beacon-automated-bombadil -->';
const STANDALONE_MARKER = '<!-- beacon-automated-bombadil-standalone -->';
const LABEL = 'bombadil';
export const GITHUB_ISSUE_BODY_MAX = 60_000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Demo build tracker (default) or standalone no-HA tracker. */
export function trackerProfile(env = process.env) {
  const kind = String(env.BOMBADIL_TRACKER_KIND || 'demo').toLowerCase();
  if (kind === 'standalone') {
    return {
      kind: 'standalone',
      marker: STANDALONE_MARKER,
      title: 'Nightly Bombadil standalone property violations',
      intro: 'Nightly Bombadil property-based UI testing found violations on the standalone (no Home Assistant) build.',
      artifactPrefix: 'bombadil-standalone',
      reproduceBuild: [
        '2. `npm run build`',
        '3. Start standalone with no HA:',
        '',
        '```bash',
        'mkdir -p /tmp/beacon-bombadil-data',
        'env -u HA_URL -u HA_TOKEN -u SUPERVISOR_TOKEN \\',
        '  BEACON_PORT=4174 BEACON_DATA=/tmp/beacon-bombadil-data BEACON_DIST="$PWD/dist" \\',
        '  BEACON_DISABLE_JOBS=1 node server.cjs',
        '```',
        '',
        '4. `node scripts/bombadil-standalone-seed.mjs --base-url=http://127.0.0.1:4174 --server-log=...`',
        '5. Download the Bombadil artifact from the run linked above.',
        '6. Reproduce with the same viewport, cookie, and specification:',
        '',
        '```bash',
        'npx --yes @antithesishq/bombadil@0.9.0 browser test \\',
        '  --reproduce=./path/to/trace \\',
        '  --width=WIDTH --height=HEIGHT \\',
        '  --cookie="beacon_session=TOKEN" \\',
        '  --headless --no-sandbox \\',
        '  "http://127.0.0.1:4174/" \\',
        '  bombadil/standalone.ts',
        '```',
      ],
    };
  }
  return {
    kind: 'demo',
    marker: DEMO_MARKER,
    title: 'Nightly Bombadil property violations',
    intro: 'Nightly Bombadil property-based UI testing found violations on the demo build.',
    artifactPrefix: 'bombadil',
    reproduceBuild: [
      '2. `npx vite build --mode demo`',
      '3. `npx vite preview --host 127.0.0.1 --port 4173 --strictPort`',
      '4. Download the Bombadil artifact from the run linked above.',
      '5. Reproduce with the same viewport and specification:',
      '',
      '```bash',
      'npx --yes @antithesishq/bombadil@0.9.0 browser test \\',
      '  --reproduce=./path/to/trace \\',
      '  --width=WIDTH --height=HEIGHT \\',
      '  --headless --no-sandbox \\',
      '  "http://127.0.0.1:4173/?bombadil=1" \\',
      '  bombadil/specification.ts',
      '```',
    ],
  };
}

/** @deprecated use trackerProfile().marker — kept for existing tests */
export const MARKER = DEMO_MARKER;

function requireEnv(name, env = process.env) {
  const value = env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

async function gh(pathname, { method = 'GET', body } = {}) {
  const token = requireEnv('GITHUB_TOKEN');
  const res = await fetch(`https://api.github.com${pathname}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (!res.ok) {
    throw new Error(`${method} ${pathname} → ${res.status}: ${text}`);
  }
  return json;
}

async function ensureLabel(owner, repo, name, color, description) {
  const existing = await gh(`/repos/${owner}/${repo}/labels/${encodeURIComponent(name)}`).catch(() => null);
  if (existing) return;
  await gh(`/repos/${owner}/${repo}/labels`, {
    method: 'POST',
    body: { name, color, description },
  }).catch((err) => {
    if (!String(err.message).includes('422')) throw err;
  });
}

function truncate(text, maxLen = 400) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

/**
 * Normalize one `bombadil trace --json` state line into violation rows.
 * Bombadil 0.9.0 stores `{ name, violation }` under `metadata.violations`.
 */
export function violationsFromTraceState(state) {
  if (!state || typeof state !== 'object') return [];
  const meta = state.metadata && typeof state.metadata === 'object'
    ? state.metadata
    : {};
  const violations = state.violations
    || state.property_violations
    || meta.violations
    || [];
  const rows = [];
  for (const item of violations) {
    const name = typeof item === 'string'
      ? item
      : (item.property || item.name || item.id);
    if (!name) continue;
    const detail = typeof item === 'string'
      ? ''
      : (item.message || item.detail || (
        item.violation != null ? JSON.stringify(item.violation) : JSON.stringify(item)
      ));
    rows.push({
      property: name,
      detail: truncate(detail, 800),
      stateIndex: state.index ?? state.state_index ?? null,
    });
  }
  return rows;
}

/**
 * Prefer structured violations from `bombadil trace --json`. Fall back to
 * scanning the job log for violated property names.
 */
export function collectViolations({ tracePath, logPath, bombadilBin } = {}) {
  const byProperty = new Map();

  if (tracePath && existsSync(tracePath)) {
    const bin = bombadilBin || 'bombadil';
    const parts = bin.trim().split(/\s+/).filter(Boolean);
    const result = spawnSync(parts[0], [...parts.slice(1), 'trace', tracePath, '--json'], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
    if (result.status === 0 && result.stdout) {
      for (const line of result.stdout.split('\n')) {
        if (!line.trim()) continue;
        let state;
        try { state = JSON.parse(line); } catch { continue; }
        for (const row of violationsFromTraceState(state)) {
          if (!byProperty.has(row.property)) byProperty.set(row.property, row);
        }
      }
    }
  }

  if (byProperty.size === 0 && logPath && existsSync(logPath)) {
    const log = readFileSync(logPath, 'utf8');
    const propertyHits = [
      ...log.matchAll(/property\s+`?([A-Za-z0-9_]+)`?\s+(?:was\s+)?violated/gi),
      ...log.matchAll(/violated(?:\s+property)?\s+`?([A-Za-z0-9_]+)`?/gi),
      ...log.matchAll(/Property\s+([A-Za-z0-9_]+)\s+failed/gi),
      // Bombadil 0.9.0 console: "noRawErrorTextInUi was violated:"
      // Anchor to line start so ordinary prose mentioning "was violated" is ignored.
      ...log.matchAll(/^([A-Za-z][A-Za-z0-9_]*)\s+was\s+violated\b/gim),
    ];
    for (const match of propertyHits) {
      const name = match[1];
      if (!byProperty.has(name)) {
        byProperty.set(name, { property: name, detail: '', stateIndex: null });
      }
    }
  }

  return [...byProperty.values()].sort((a, b) => a.property.localeCompare(b.property));
}

/**
 * Merge prior open-issue property sections with the latest run so we keep
 * one tracker and dedupe by property name (latest run wins per property).
 */
export function mergeProperties(previousBody, latestViolations) {
  const map = new Map();
  if (previousBody) {
    const block = previousBody.match(/## Failing properties\n\n([\s\S]*?)\n## Minimal reproduction/);
    if (block) {
      for (const chunk of block[1].split(/\n(?=- \*\*`)/)) {
        const name = chunk.match(/^\s*- \*\*`([^`]+)`\*\*/)?.[1];
        if (name) map.set(name, chunk.trim());
      }
    }
  }
  for (const v of latestViolations) {
    const lines = [
      `- **\`${v.property}\`**`,
      v.stateIndex != null ? `  - Trace state: ${v.stateIndex}` : null,
      v.detail ? `  - Detail: ${v.detail}` : '  - Detail: see trace artifact',
    ].filter(Boolean);
    map.set(v.property, lines.join('\n'));
  }
  return [...map.keys()].sort().map((key) => map.get(key));
}

export function buildBody(violations, env = process.env, options = {}) {
  const maxLen = options.maxLen ?? GITHUB_ISSUE_BODY_MAX;
  const previousBody = options.previousBody || '';
  const profile = options.profile || trackerProfile(env);
  const server = env.GITHUB_SERVER_URL || 'https://github.com';
  const repo = requireEnv('GITHUB_REPOSITORY', env);
  const runId = requireEnv('GITHUB_RUN_ID', env);
  const sha = env.GITHUB_SHA || '';
  const viewport = env.BOMBADIL_VIEWPORT || 'unknown';
  const runUrl = `${server}/${repo}/actions/runs/${runId}`;
  const artifactName = `${profile.artifactPrefix}-${viewport}-${runId}`;
  const width = viewport.split('x')[0] || '1280';
  const height = viewport.split('x')[1] || '800';

  const propertyBlocks = mergeProperties(previousBody, violations);
  const propertyNames = propertyBlocks
    .map((block) => block.match(/^\s*- \*\*`([^`]+)`\*\*/)?.[1])
    .filter(Boolean);

  const footer = [
    '',
    '---',
    '',
    'This issue is maintained by `.github/workflows/bombadil.yml`. Later scheduled failures update this issue instead of opening a duplicate. Dedupe is by property name. Confirmed product defects get a separate `bug` issue; see `bombadil/FALSE_ALARMS.md` before silencing a property.',
  ].join('\n');

  const header = [
    profile.marker,
    '',
    profile.intro,
    '',
    `- Latest run: ${runUrl}`,
    `- Latest artifact: [${artifactName}](${runUrl}#artifacts)`,
    `- Latest viewport: \`${viewport}\``,
    sha ? `- Latest commit: \`${sha}\`` : null,
    `- Properties in this tracker: ${propertyNames.map((name) => `\`${name}\``).join(', ') || '_none_'}`,
    '',
    '## Failing properties',
    '',
  ].filter((line) => line !== null);

  const reproduction = [
    '',
    '## Minimal reproduction',
    '',
    '1. `npm ci`',
    ...profile.reproduceBuild.map((line) => line
      .replace('--width=WIDTH', `--width=${width}`)
      .replace('--height=HEIGHT', `--height=${height}`)),
    '',
    'Inspect with `bombadil browser inspect ./path/to/trace`.',
  ];

  let body = [...header, ...propertyBlocks, ...reproduction, footer].join('\n');
  if (body.length > maxLen) {
    body = `${body.slice(0, Math.max(0, maxLen - 80))}\n\n_…truncated. See ${runUrl}_\n`;
  }
  return body;
}

async function main() {
  const [owner, repo] = requireEnv('GITHUB_REPOSITORY').split('/');
  const profile = trackerProfile(process.env);
  const viewport = process.env.BOMBADIL_VIEWPORT || 'unknown';
  const tracePath = process.env.BOMBADIL_TRACE
    || path.join(root, `artifacts/${profile.artifactPrefix}-${viewport}/trace`);
  const logPath = process.env.BOMBADIL_LOG
    || path.join(root, `artifacts/${profile.artifactPrefix}-${viewport}/bombadil.log`);

  const violations = collectViolations({
    tracePath,
    logPath,
    bombadilBin: process.env.BOMBADIL_BIN || path.join(root, 'node_modules/.bin/bombadil'),
  });

  if (violations.length === 0) {
    console.log('No structured property violations found; nothing to file.');
    return;
  }

  await ensureLabel(owner, repo, LABEL, '0E8A16', 'Nightly Bombadil property-based UI test');

  const result = await upsertTrackerIssue({
    api: gh,
    owner,
    repo,
    marker: profile.marker,
    title: profile.title,
    buildIssueBody: (previousBody) => buildBody(violations, process.env, {
      previousBody,
      profile,
    }),
  });
  console.log(`${result.action === 'updated' ? 'Updated' : 'Opened'} issue #${result.number}`);
}

export const TRACKER_TITLE = 'Nightly Bombadil property violations';

async function listOpenTrackers(api, owner, repo, marker = DEMO_MARKER) {
  const open = await api(
    `/repos/${owner}/${repo}/issues?state=open&labels=${encodeURIComponent(LABEL)}&per_page=50`,
  );
  return (open || [])
    .filter((issue) => !issue.pull_request && String(issue.body || '').includes(marker))
    .sort((a, b) => a.number - b.number);
}

/**
 * Combine failing-property sections from every open tracker so a later
 * upsert does not drop properties that only landed on a duplicate.
 */
export function combinedTrackerPreviousBody(trackers) {
  const map = new Map();
  let fallback = '';
  for (const tracker of trackers) {
    fallback = tracker.body || fallback;
    for (const chunk of mergeProperties(tracker.body || '', [])) {
      const name = chunk.match(/^\s*- \*\*`([^`]+)`\*\*/)?.[1];
      if (name) map.set(name, chunk);
    }
  }
  if (map.size === 0) return fallback;
  const blocks = [...map.keys()].sort().map((key) => map.get(key));
  return `## Failing properties\n\n${blocks.join('\n\n')}\n## Minimal reproduction`;
}

async function closeDuplicateTrackers(api, owner, repo, keepNumber, trackers) {
  for (const tracker of trackers) {
    if (tracker.number === keepNumber) continue;
    await api(`/repos/${owner}/${repo}/issues/${tracker.number}`, {
      method: 'PATCH',
      body: { state: 'closed', state_reason: 'not_planned' },
    });
  }
}

/**
 * Keep exactly one open tracker. If an open issue with the marker exists, it
 * is updated in place (PATCH) and no new issue is opened. Extra open trackers
 * from an earlier parallel-viewport race are folded into the oldest and
 * closed. Only when none is open do we create one. The two nightly viewports
 * run in parallel, so after creating we re-list and, if a sibling job also
 * created one, fold ours into the oldest open tracker and close ours as a
 * duplicate.
 *
 * `api(pathname, { method, body })` is injected so this is unit-testable.
 */
export async function upsertTrackerIssue({
  api,
  owner,
  repo,
  buildIssueBody,
  marker = DEMO_MARKER,
  title = TRACKER_TITLE,
}) {
  const trackers = await listOpenTrackers(api, owner, repo, marker);
  const existing = trackers[0];

  if (existing) {
    const body = buildIssueBody(combinedTrackerPreviousBody(trackers));
    assertBodySize(body);
    await api(`/repos/${owner}/${repo}/issues/${existing.number}`, {
      method: 'PATCH',
      body: { title, body, labels: [LABEL] },
    });
    await closeDuplicateTrackers(api, owner, repo, existing.number, trackers);
    return { action: 'updated', number: existing.number };
  }

  const body = buildIssueBody('');
  assertBodySize(body);
  const created = await api(`/repos/${owner}/${repo}/issues`, {
    method: 'POST',
    body: { title, body, labels: [LABEL] },
  });

  const after = await listOpenTrackers(api, owner, repo, marker);
  const oldest = after[0] || created;
  if (oldest.number !== created.number || after.length > 1) {
    const merged = buildIssueBody(combinedTrackerPreviousBody(after));
    assertBodySize(merged);
    await api(`/repos/${owner}/${repo}/issues/${oldest.number}`, {
      method: 'PATCH',
      body: { title, body: merged, labels: [LABEL] },
    });
    await closeDuplicateTrackers(api, owner, repo, oldest.number, after);
    if (created.number !== oldest.number && !after.some((issue) => issue.number === created.number)) {
      await api(`/repos/${owner}/${repo}/issues/${created.number}`, {
        method: 'PATCH',
        body: { state: 'closed', state_reason: 'not_planned' },
      });
    }
    return { action: 'updated', number: oldest.number };
  }
  return { action: 'created', number: created.number };
}

function assertBodySize(body) {
  if (body.length > GITHUB_ISSUE_BODY_MAX) {
    throw new Error(`Issue body still exceeds cap (${body.length} > ${GITHUB_ISSUE_BODY_MAX})`);
  }
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
