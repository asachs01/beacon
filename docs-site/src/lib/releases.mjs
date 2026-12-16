/**
 * Release notes for the What's New page and its Markdown twin.
 * Same behavior as src/docs-tooling/whats-new.ts. This copy is plain
 * JavaScript so the docs build can load it on Node 20.
 */

const REPO = 'asachs01/beacon';
const LIMIT = 20;

export function parseChangelog(markdown, limit = LIMIT) {
  const releases = [];
  let current = null;

  for (const line of String(markdown).split(/\r?\n/)) {
    const match = line.match(/^#{1,2} \[([^\]]+)\](?:\([^)]*\))? \((\d{4}-\d{2}-\d{2})\)\s*$/);
    if (match) {
      if (current) releases.push(current);
      current = { version: match[1], date: match[2], lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) releases.push(current);

  return releases.slice(0, limit).map((release) => ({
    version: release.version.replace(/^v/, ''),
    date: release.date,
    notes: trimNotes(release.lines.join('\n')),
  }));
}

function trimNotes(notes) {
  return notes.replace(/^\n+/, '').replace(/\n+$/, '');
}

let defaultLoad = null;

export function loadWhatsNew(options = {}) {
  const useDefault = options.fetchImpl == null && options.changelogText == null && options.token == null;
  if (useDefault && defaultLoad) return defaultLoad;
  const promise = loadWhatsNewUncached(options);
  if (useDefault) defaultLoad = promise;
  return promise;
}

async function loadWhatsNewUncached(options) {
  const changelogText = options.changelogText ?? (await readChangelog());
  try {
    const releases = await fetchGitHubReleases(options.fetchImpl ?? fetch, options.token ?? tokenFromEnv());
    if (releases.length > 0) return { source: 'github', releases };
  } catch (err) {
    console.warn("What's New: GitHub releases unavailable, using CHANGELOG.md.", err);
  }
  return { source: 'changelog', releases: parseChangelog(changelogText) };
}

function tokenFromEnv() {
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;
}

async function readChangelog() {
  const { existsSync, readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const candidates = [
    path.resolve(process.cwd(), 'CHANGELOG.md'),
    path.resolve(process.cwd(), '../CHANGELOG.md'),
  ];
  const file = candidates.find((candidate) => existsSync(candidate));
  if (!file) throw new Error("CHANGELOG.md not found for the What's New fallback");
  return readFileSync(file, 'utf8');
}

async function fetchGitHubReleases(fetchImpl, token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'beacon-docs',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetchImpl(`https://api.github.com/repos/${REPO}/releases?per_page=${LIMIT}`, {
    headers,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`GitHub releases responded ${response.status}`);
  const body = await response.json();
  if (!Array.isArray(body)) throw new Error('GitHub releases response was not a list');

  return body
    .slice(0, LIMIT)
    .map((entry) => {
      const version = String(entry.tag_name || entry.name || '').replace(/^v/, '');
      const date = String(entry.published_at || '').slice(0, 10);
      return { version, date, notes: trimNotes(entry.body || '') };
    })
    .filter((release) => release.version);
}

export function formatReleaseDate(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}
