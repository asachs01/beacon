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

  it('wires the TestFlight workflow to published releases and ASC API secrets', () => {
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toMatch(/release:\s*\n\s*types:\s*\[published\]/);
    expect(workflow).toContain('APP_STORE_CONNECT_API_KEY_ID');
    expect(workflow).toContain('APP_STORE_CONNECT_ISSUER_ID');
    expect(workflow).toContain('APP_STORE_CONNECT_API_KEY_P8_BASE64');
    expect(workflow).toContain('APPLE_TEAM_ID');
    expect(workflow).toContain('-allowProvisioningUpdates');
    expect(workflow).toContain('CODE_SIGN_STYLE=Automatic');
    expect(workflow).toContain('npx cap sync ios');
    expect(workflow).toContain('xcrun altool --upload-app');
    expect(workflow).toContain('APPLE_DISTRIBUTION_CERTIFICATE_P12_BASE64');
    expect(workflow).toContain('Upload only. Do not submit for App Store review.');
    expect(workflow).not.toMatch(/\bsubmit_for_review\b|\bdeliver\s*\(/);
    // Marketing version from tag without v; build from run number.
    expect(workflow).toContain('version="${RELEASE_TAG#v}"');
    expect(workflow).toContain('build="${INPUT_BUILD:-$GITHUB_RUN_NUMBER}"');
  });
});
