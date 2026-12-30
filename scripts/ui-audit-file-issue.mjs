/**
 * Create or update a single open GitHub issue for nightly UI audit failures.
 * Dedupes on the HTML marker below plus the automated-ui-audit label.
 *
 * Issue bodies are capped under GitHub's 65536-character limit. The full
 * report lives in the workflow artifact; the issue links to that run.
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKER = '<!-- beacon-automated-ui-audit -->';
const LABELS = ['bug', 'automated-ui-audit'];
/** Hard ceiling safely under GitHub's 65536 issue body limit. */
export const GITHUB_ISSUE_BODY_MAX = 60_000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reportPath = path.join(root, 'artifacts/ui-audit/report.json');
const reportMdPath = path.join(root, 'artifacts/ui-audit/report.md');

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
    // Race with another run creating the same label.
    if (!String(err.message).includes('422')) throw err;
  });
}

function truncateMessage(message, maxLen = 280) {
  const text = String(message || '').replace(/\s+/g, ' ').trim();
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

/**
 * Build a GitHub issue body that stays under GITHUB_ISSUE_BODY_MAX.
 * Prefers a short failure summary plus a link to the full run artifact
 * instead of embedding report.md (which blew past 65536).
 */
export function buildBody(report, reportMd, env = process.env, options = {}) {
  const maxLen = options.maxLen ?? GITHUB_ISSUE_BODY_MAX;
  const server = env.GITHUB_SERVER_URL || 'https://github.com';
  const repo = requireEnv('GITHUB_REPOSITORY', env);
  const runId = requireEnv('GITHUB_RUN_ID', env);
  const sha = env.GITHUB_SHA || '';
  const runUrl = `${server}/${repo}/actions/runs/${runId}`;
  const artifactName = `ui-audit-${runId}`;
  const artifactUrl = `${runUrl}#artifacts`;
  const allFailures = (report.findings || []).filter((f) => f.severity === 'error');
  const errorCount = report.errorCount ?? allFailures.length;

  const footer = [
    '',
    '---',
    '',
    'This issue is maintained by `.github/workflows/ui-audit.yml`. A later scheduled failure updates this issue instead of opening a duplicate.',
  ].join('\n');

  const header = [
    MARKER,
    '',
    'Automated nightly Playwright UI & setup audit found failures on `main`.',
    '',
    `- Run: ${runUrl}`,
    `- Full report artifact: [${artifactName}](${artifactUrl}) (download \`report.md\` / \`report.json\` from that run)`,
    sha ? `- Commit: ${sha}` : null,
    `- Errors: ${errorCount}`,
    `- Screenshots captured: ${report.screenshotCount ?? 0}`,
    '',
    '## Failing checks',
    '',
  ].filter((line) => line !== null);

  // Budget remaining characters for the failure list + footer.
  const reserved = header.join('\n').length + footer.length + 80;
  let budget = Math.max(500, maxLen - reserved);

  const failureLines = [];
  if (allFailures.length === 0) {
    failureLines.push('_No structured findings were present; see the workflow artifact._');
  } else {
    let omitted = 0;
    for (let i = 0; i < allFailures.length; i += 1) {
      const f = allFailures[i];
      const line = `- **${f.check}**: ${truncateMessage(f.message)}`;
      if (line.length + 1 > budget) {
        omitted = allFailures.length - i;
        break;
      }
      failureLines.push(line);
      budget -= line.length + 1;
    }
    if (omitted > 0) {
      const note = `_…and ${omitted} more error(s). See the full report in the artifact linked above._`;
      if (note.length + 1 <= budget) {
        failureLines.push(note);
      } else if (failureLines.length) {
        failureLines.pop();
        failureLines.push(note);
      }
    }
  }

  // Do not embed report.md — that previously pushed the body over GitHub's limit.
  // Keep a one-line pointer when a local report exists so humans know to open the artifact.
  const reportNote = reportMd
    ? ['', `_Full \`report.md\` is in the workflow artifact (not inlined here to stay under GitHub's issue body limit)._`]
    : [];

  let body = [...header, ...failureLines, ...reportNote, footer].join('\n');
  if (body.length > maxLen) {
    body = `${body.slice(0, Math.max(0, maxLen - 80))}\n\n_…truncated. See ${artifactUrl}_\n`;
  }
  return body;
}

async function main() {
  if (!existsSync(reportPath)) {
    throw new Error(`Missing audit report at ${reportPath}`);
  }
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  if (report.ok) {
    console.log('Report is ok; nothing to file.');
    return;
  }
  const reportMd = existsSync(reportMdPath) ? readFileSync(reportMdPath, 'utf8') : '';
  const [owner, repo] = requireEnv('GITHUB_REPOSITORY').split('/');

  await ensureLabel(owner, repo, 'automated-ui-audit', '5319E7', 'Opened or updated by the nightly UI audit workflow');
  await ensureLabel(owner, repo, 'bug', 'd73a4a', 'Something isn\'t working');

  const open = await gh(
    `/repos/${owner}/${repo}/issues?state=open&labels=${encodeURIComponent('automated-ui-audit')}&per_page=50`,
  );
  const existing = (open || []).find((issue) => String(issue.body || '').includes(MARKER));
  const title = 'Nightly UI audit failures';
  const body = buildBody(report, reportMd);

  if (body.length > GITHUB_ISSUE_BODY_MAX) {
    throw new Error(`Issue body still exceeds cap (${body.length} > ${GITHUB_ISSUE_BODY_MAX})`);
  }

  if (existing) {
    await gh(`/repos/${owner}/${repo}/issues/${existing.number}`, {
      method: 'PATCH',
      body: { title, body, labels: LABELS },
    });
    console.log(`Updated issue #${existing.number}`);
    return;
  }

  const created = await gh(`/repos/${owner}/${repo}/issues`, {
    method: 'POST',
    body: { title, body, labels: LABELS },
  });
  console.log(`Opened issue #${created.number}`);
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
