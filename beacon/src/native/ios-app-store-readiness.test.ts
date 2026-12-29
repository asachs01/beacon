import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

describe('iOS App Store / TestFlight readiness', () => {
  const infoPlist = read('ios/App/App/Info.plist');
  const privacy = read('ios/App/App/PrivacyInfo.xcprivacy');
  const exportOptions = read('ios/App/ExportOptions.plist');
  const capacitorConfig = read('capacitor.config.ts');
  const workflow = read('.github/workflows/ios-testflight.yml');
  const releaseWorkflow = read('.github/workflows/release.yml');
  const pbxproj = read('ios/App/App.xcodeproj/project.pbxproj');

  it('declares export compliance as exempt encryption', () => {
    expect(infoPlist).toMatch(
      /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\s*\/>/,
    );
  });

  it('ships a privacy manifest and includes it in the Xcode target', () => {
    expect(existsSync(join(root, 'ios/App/App/PrivacyInfo.xcprivacy'))).toBe(true);
    expect(privacy).toContain('NSPrivacyTracking');
    expect(privacy).toContain('NSPrivacyCollectedDataTypes');
    expect(privacy).toContain('NSPrivacyAccessedAPITypes');
    expect(pbxproj).toContain('PrivacyInfo.xcprivacy in Resources');
  });

  it('keeps Capacitor appId and iOS scheme aligned with the bundle id', () => {
    expect(capacitorConfig).toContain("appId: 'com.sachshaus.beacon'");
    expect(capacitorConfig).toContain("scheme: 'Beacon'");
    expect(pbxproj).toContain('PRODUCT_BUNDLE_IDENTIFIER = com.sachshaus.beacon;');
    expect(pbxproj).toContain('CODE_SIGN_STYLE = Automatic;');
    expect(pbxproj).toContain('ProvisioningStyle = Automatic;');
  });

  it('exports for App Store Connect with automatic signing', () => {
    expect(exportOptions).toContain('<string>app-store-connect</string>');
    expect(exportOptions).toContain('<string>automatic</string>');
    expect(exportOptions).toContain('$(APPLE_TEAM_ID)');
    expect(exportOptions).not.toContain('provisioningProfiles');
  });

  it('checks in a shared App archive scheme for CI', () => {
    const schemePath = 'ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme';
    expect(existsSync(join(root, schemePath))).toBe(true);
    const scheme = read(schemePath);
    expect(scheme).toContain('BlueprintName = "App"');
    expect(scheme).toContain('buildForArchiving = "YES"');
  });

  it('exposes a reusable TestFlight workflow with ASC API secrets and automatic signing', () => {
    expect(workflow).toContain('workflow_call:');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).not.toMatch(/^\s*release:\s*$/m);
    expect(workflow).not.toContain('types: [published]');
    expect(workflow).toContain('APP_STORE_CONNECT_API_KEY_ID');
    expect(workflow).toContain('APP_STORE_CONNECT_ISSUER_ID');
    expect(workflow).toContain('APP_STORE_CONNECT_API_KEY_P8_BASE64');
    expect(workflow).toContain('APPLE_TEAM_ID');
    expect(workflow).toContain('-allowProvisioningUpdates');
    expect(workflow).toContain('CODE_SIGN_STYLE=Automatic');
    // Automatic signing must not force a distribution identity; that causes
    // "conflicting provisioning settings" (exit 65) on archive.
    expect(workflow).not.toMatch(/CODE_SIGN_IDENTITY\s*=/);
    expect(workflow).toContain('npx cap sync ios');
    expect(workflow).toContain('xcrun altool --upload-app');
    expect(workflow).toContain('APPLE_DISTRIBUTION_CERTIFICATE_P12_BASE64');
    expect(workflow).toContain('Upload only. Do not submit for App Store review.');
    expect(workflow).toContain('report_xcode_failure');
    expect(workflow).not.toMatch(/\bsubmit_for_review\b|\bdeliver\s*\(/);
    expect(workflow).toContain('retention-days: 1');
    // Marketing version from tag without v; build is 1000 + run number.
    expect(workflow).toContain('version="${INPUT_TAG#v}"');
    expect(workflow).toContain('build=$((1000 + GITHUB_RUN_NUMBER))');
  });

  it('never sets CODE_SIGN_IDENTITY while using automatic signing in ios-testflight.yml', () => {
    expect(workflow).toContain('CODE_SIGN_STYLE=Automatic');
    expect(workflow).not.toMatch(/CODE_SIGN_IDENTITY\s*=/);
    expect(workflow).toContain('Do not set CODE_SIGN_IDENTITY with CODE_SIGN_STYLE=Automatic');
  });

  it('guards report_xcode_failure against set -euo pipefail and SIGPIPE from grep|head', () => {
    const fn = workflow.match(/report_xcode_failure\(\)\s*\{[\s\S]*?\n {10}\}/)?.[0];
    expect(fn).toBeTruthy();
    expect(fn).toContain('set +e');
    expect(fn).toContain('set +o pipefail');
    // Both summary extractions must tolerate grep exit 1 / SIGPIPE 141.
    expect(fn).toMatch(/summary="\$\([\s\S]*?\)" \|\| true/);
    expect(fn).toContain('::error::');
  });

  it('calls the TestFlight reusable workflow from release.yml when a version is cut', () => {
    expect(releaseWorkflow).toContain('uses: ./.github/workflows/ios-testflight.yml');
    expect(releaseWorkflow).toMatch(
      /ios-testflight:[\s\S]*?needs:\s*release[\s\S]*?if:\s*needs\.release\.outputs\.released\s*==\s*'true'/,
    );
    expect(releaseWorkflow).toContain('secrets: inherit');
    expect(releaseWorkflow).toContain('tag: ${{ needs.release.outputs.tag }}');
    expect(releaseWorkflow).toContain('version_name: ${{ needs.release.outputs.version }}');
  });
});
