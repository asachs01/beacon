import { describe, expect, it } from 'vitest';
import {
  GITHUB_ISSUE_BODY_MAX,
  buildBody,
} from '../../scripts/ui-audit-file-issue.mjs';

const env = {
  GITHUB_SERVER_URL: 'https://github.com',
  GITHUB_REPOSITORY: 'asachs01/beacon',
  GITHUB_RUN_ID: '52553507827',
  GITHUB_SHA: 'abc123deadbeef',
};

function makeReport(errorCount: number) {
  const findings = Array.from({ length: errorCount }, (_, i) => ({
    severity: 'error' as const,
    check: 'navigation',
    message: `desktop-1280x800/skylight/view-${i}: locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting for getByRole('button')\n  - <div class="setup-checklist-overlay"> intercepts pointer events\n${'x'.repeat(400)}`,
  }));
  return {
    ok: false,
    errorCount,
    screenshotCount: 74,
    findings,
  };
}

describe('ui-audit issue body cap', () => {
  it('stays under the GitHub limit even with a huge report.md and many failures', () => {
    const report = makeReport(80);
    const reportMd = `# Beacon UI audit report\n\n${'failure line\n'.repeat(20_000)}`;
    const body = buildBody(report, reportMd, env);

    expect(body.length).toBeLessThanOrEqual(GITHUB_ISSUE_BODY_MAX);
    expect(body.length).toBeLessThan(65_536);
    expect(body).toContain('<!-- beacon-automated-ui-audit -->');
    expect(body).toContain('https://github.com/asachs01/beacon/actions/runs/52553507827#artifacts');
    expect(body).toContain('ui-audit-52553507827');
    expect(body).not.toContain('```markdown');
    expect(body).not.toContain(reportMd.slice(0, 80));
  });

  it('keeps a hard ceiling when maxLen is tight', () => {
    const report = makeReport(40);
    const body = buildBody(report, 'enormous '.repeat(5000), env, { maxLen: 4_000 });
    expect(body.length).toBeLessThanOrEqual(4_000);
    expect(body).toContain('#artifacts');
  });

  it('exports a cap safely under GitHub\'s 65536 limit', () => {
    expect(GITHUB_ISSUE_BODY_MAX).toBeLessThan(65_536);
    expect(GITHUB_ISSUE_BODY_MAX).toBeGreaterThan(10_000);
  });
});
