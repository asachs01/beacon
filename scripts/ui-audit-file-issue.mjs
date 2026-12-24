/**
 * Create or update a single open GitHub issue for nightly UI audit failures.
 * Dedupes on the HTML marker below plus the automated-ui-audit label.
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKER = '<!-- beacon-automated-ui-audit -->';
const LABELS = ['bug', 'automated-ui-audit'];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reportPath = path.join(root, 'artifacts/ui-audit/report.json');
const reportMdPath = path.join(root, 'artifacts/ui-audit/report.md');

function requireEnv(name) {
  const value = process.env[name];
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

function buildBody(report, reportMd) {
  const server = process.env.GITHUB_SERVER_URL || 'https://github.com';
  const repo = requireEnv('GITHUB_REPOSITORY');
  const runId = requireEnv('GITHUB_RUN_ID');
  const sha = process.env.GITHUB_SHA || '';
  const runUrl = `${server}/${repo}/actions/runs/${runId}`;
  const failures = (report.findings || []).filter((f) => f.severity === 'error').slice(0, 40);
  const lines = [
    MARKER,
    '',
    'Automated nightly Playwright UI & setup audit found failures on `main`.',
    '',
    `- Run: ${runUrl}`,
    `- Artifact: \`ui-audit-${runId}\` on that run`,
    sha ? `- Commit: ${sha}` : null,
    `- Errors: ${report.errorCount ?? failures.length}`,
    `- Screenshots captured: ${report.screenshotCount ?? 0}`,
    '',
    '## Failing checks',
    '',
  ].filter((line) => line !== null);

  if (failures.length === 0) {
    lines.push('_No structured findings were present; see the workflow log and artifact._');
  } else {
    for (const f of failures) {
      lines.push(`- **${f.check}**: ${f.message}`);
    }
  }

  if (reportMd) {
    lines.push('', '<details><summary>Full report.md</summary>', '', '```markdown', reportMd.trim(), '```', '', '</details>');
  }

  lines.push(
    '',
    '---',
    '',
    'This issue is maintained by `.github/workflows/ui-audit.yml`. A later scheduled failure updates this issue instead of opening a duplicate.',
  );
  return lines.join('\n');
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

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
