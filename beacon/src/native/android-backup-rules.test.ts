import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(__dirname, '../..');

function read(rel: string): string {
  return readFileSync(path.join(repoRoot, rel), 'utf8');
}

interface BackupRule {
  kind: 'include' | 'exclude';
  domain: string;
  path: string;
}

/**
 * Locations that can hold the Home Assistant URL or token, the add-on
 * pairing session, or WebView cookies and localStorage. SharedPreferences
 * and the WebView profile are excluded as whole files or directories
 * because a single key or cookie cannot be left out on its own.
 */
const SECRET_EXCLUDES: ReadonlyArray<Pick<BackupRule, 'domain' | 'path'>> = [
  { domain: 'sharedpref', path: 'CapacitorStorage.xml' },
  { domain: 'sharedpref', path: 'CapacitorStorage.xml.bak' },
  { domain: 'root', path: 'app_webview' },
  // Keystore-backed vault: calendar passwords, OAuth tokens, and account labels.
  { domain: 'sharedpref', path: 'WSSecureStorageSharedPreferences.xml' },
  { domain: 'sharedpref', path: 'WSSecureStorageSharedPreferences.xml.bak' },
];

function rulesIn(xml: string): BackupRule[] {
  const rules: BackupRule[] = [];
  for (const match of xml.matchAll(/<(include|exclude)\b([^>]*?)\/?>/g)) {
    const attrs = match[2] ?? '';
    const domain = /(?:^|\s)domain="([^"]*)"/.exec(attrs)?.[1];
    const rulePath = /(?:^|\s)path="([^"]*)"/.exec(attrs)?.[1];
    if (!domain || rulePath === undefined) {
      throw new Error(`backup rule is missing domain or path: ${match[0]}`);
    }
    rules.push({ kind: match[1] as BackupRule['kind'], domain, path: rulePath });
  }
  return rules;
}

function section(xml: string, name: string): string {
  const match = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(xml);
  if (!match?.[1]) throw new Error(`missing <${name}> section`);
  return match[1];
}

function expectSecretsExcluded(xml: string): void {
  const rules = rulesIn(xml);
  for (const secret of SECRET_EXCLUDES) {
    const excludes = rules.filter(
      (rule) => rule.kind === 'exclude' && rule.domain === secret.domain && rule.path === secret.path,
    );
    expect(excludes).toEqual([{ kind: 'exclude', ...secret }]);
    const includes = rules.filter(
      (rule) => rule.kind === 'include' && rule.domain === secret.domain && rule.path === secret.path,
    );
    expect(includes).toEqual([]);
  }
}

describe('Android backup leaves login tokens and pairing secrets behind', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const backupRules = read('android/app/src/main/res/xml/backup_rules.xml');
  const extractionRules = read('android/app/src/main/res/xml/data_extraction_rules.xml');
  const gradle = read('android/variables.gradle');

  it('keeps minSdk 24 and targetSdk 36', () => {
    expect(gradle).toMatch(/minSdkVersion\s*=\s*24\b/);
    expect(gradle).toMatch(/targetSdkVersion\s*=\s*36\b/);
  });

  it('points both backup generations at the exclusion files', () => {
    expect(manifest).toContain('android:allowBackup="true"');
    expect(manifest).toContain('android:fullBackupContent="@xml/backup_rules"');
    expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');
    expect(manifest).toContain('tools:targetApi="31"');
  });

  it('excludes CapacitorStorage and WebView data on Android 11 and older', () => {
    expect(backupRules).toContain('<full-backup-content>');
    expect(backupRules).toContain('</full-backup-content>');
    expectSecretsExcluded(backupRules);
  });

  it('excludes the same locations from cloud backup and device transfer', () => {
    expect(extractionRules).toContain('<data-extraction-rules>');
    expect(extractionRules).toContain('</data-extraction-rules>');
    expectSecretsExcluded(section(extractionRules, 'cloud-backup'));
    expectSecretsExcluded(section(extractionRules, 'device-transfer'));
  });
});
