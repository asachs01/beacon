import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const { load: loadYaml } = require('js-yaml') as {
  load: (input: string) => unknown;
};

function read(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

/** Matches `defer` used as an identifier (not the Swift keyword statement). */
const DEFER_AS_IDENTIFIER = /(?:\b(?:func|let|var|case|enum)\s+defer\b|\.defer\s*[\(;]|\.defer\b)/;

describe('iOS App Store / TestFlight readiness', () => {
  const infoPlist = read('ios/App/App/Info.plist');
  const privacy = read('ios/App/App/PrivacyInfo.xcprivacy');
  const exportOptions = read('ios/App/ExportOptions.plist');
  const capacitorConfig = read('capacitor.config.ts');
  const workflow = read('.github/workflows/ios-testflight.yml');
  const releaseWorkflow = read('.github/workflows/release.yml');
  const pbxproj = read('ios/App/App.xcodeproj/project.pbxproj');
  const patchScript = read('scripts/ios-patch-app-signing.py');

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
  });

  it('documents manual App Store export options for the bundle id', () => {
    expect(exportOptions).toContain('<string>app-store-connect</string>');
    expect(exportOptions).toContain('<string>manual</string>');
    expect(exportOptions).toContain('com.sachshaus.beacon');
    expect(exportOptions).toContain('provisioningProfiles');
  });

  it('checks in a shared App archive scheme for CI', () => {
    const schemePath = 'ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme';
    expect(existsSync(join(root, schemePath))).toBe(true);
    const scheme = read(schemePath);
    expect(scheme).toContain('BlueprintName = "App"');
    expect(scheme).toContain('buildForArchiving = "YES"');
  });

  it('parses every GitHub Actions workflow as YAML', () => {
    const dir = join(root, '.github/workflows');
    const files = readdirSync(dir).filter(
      (name) => name.endsWith('.yml') || name.endsWith('.yaml'),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const source = readFileSync(join(dir, name), 'utf8');
      expect(() => loadYaml(source), name).not.toThrow();
    }
  });

  it('exposes a reusable TestFlight workflow with ASC upload and distribution cert secrets', () => {
    expect(workflow).toContain('workflow_call:');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).not.toMatch(/^\s*release:\s*$/m);
    expect(workflow).not.toContain('types: [published]');
    expect(workflow).toContain('APP_STORE_CONNECT_API_KEY_ID');
    expect(workflow).toContain('APP_STORE_CONNECT_ISSUER_ID');
    expect(workflow).toContain('APP_STORE_CONNECT_API_KEY_P8_BASE64');
    expect(workflow).toContain('APPLE_TEAM_ID');
    expect(workflow).toContain('APPLE_DISTRIBUTION_CERTIFICATE_P12_BASE64');
    expect(workflow).toContain('APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD');
    expect(workflow).toContain('APPLE_PROVISIONING_PROFILE_BASE64');
    expect(workflow).toContain('npx cap sync ios');
    expect(workflow).toContain('xcrun altool --upload-app');
    expect(workflow).toContain('Upload only. Do not submit for App Store review.');
    expect(workflow).toContain('report_xcode_failure');
    expect(workflow).not.toMatch(/\bsubmit_for_review\b|\bdeliver\s*\(/);
    expect(workflow).toContain('retention-days: 1');
    expect(workflow).toContain('version="${INPUT_TAG#v}"');
    expect(workflow).toContain('build=$((1000 + GITHUB_RUN_NUMBER))');
    // ITMS-90725: archive with the iOS 27 SDK on a pinned stable Xcode 27.
    expect(workflow).toContain('runs-on: xcode-27');
    expect(workflow).toContain(
      'DEVELOPER_DIR: /Applications/Xcode_27.2.app/Contents/Developer',
    );
    expect(workflow).not.toMatch(/runs-on:\s*macos-latest/);
  });

  it('imports the distribution certificate and profile secrets instead of only mentioning them', () => {
    expect(workflow).toContain('security create-keychain');
    expect(workflow).toContain('security import');
    expect(workflow).toMatch(/APPLE_DISTRIBUTION_CERTIFICATE_P12_BASE64[\s\S]*base64 -d/);
    expect(workflow).toContain('APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD');
    expect(workflow).toMatch(/APPLE_PROVISIONING_PROFILE_BASE64[\s\S]*base64 -d/);
    expect(workflow).toContain('Print :UUID');
    expect(workflow).toContain('Print :Name');
    expect(workflow).toContain('Provisioning Profiles');
    expect(workflow).toContain('-T /usr/bin/codesign');
    expect(workflow).toContain('-T /usr/bin/security');
    expect(workflow).not.toMatch(/security import[\s\S]*?-A\b/);
    // ExportOptions via PlistBuddy (YAML-safe); no column-0 XML heredoc.
    expect(workflow).toContain('EXPORT_OPTS="$RUNNER_TEMP/ExportOptions.plist"');
    expect(workflow).toContain('PlistBuddy -c "Add :signingStyle string manual"');
    expect(workflow).toContain(
      'PlistBuddy -c "Add :provisioningProfiles:com.sachshaus.beacon string',
    );
    expect(workflow).not.toMatch(/^<\?xml\b/m);
    expect(workflow).not.toMatch(/cat > "\$EXPORT_OPTS" <</);
  });

  it('scopes manual signing to the App target instead of global xcodebuild overrides', () => {
    expect(patchScript).toContain('PRODUCT_BUNDLE_IDENTIFIER = com.sachshaus.beacon;');
    expect(patchScript).toContain('"CODE_SIGN_STYLE": "Manual"');
    expect(patchScript).toContain('Apple Distribution');
    expect(patchScript).toContain('PROVISIONING_PROFILE_SPECIFIER');
    expect(patchScript).toContain('Patched App-target manual signing');
    expect(workflow).toContain('python3 "$PATCH_SCRIPT"');
    expect(workflow).toContain('base64 -d > "$PATCH_SCRIPT"');
    // Embedded blob must match scripts/ios-patch-app-signing.py exactly.
    const embedded = workflow.match(
      /printf '%s' '([A-Za-z0-9+/=]+)'\s*\\\s*\n\s*\| base64 -d > "\$PATCH_SCRIPT"/,
    );
    expect(embedded?.[1]).toBeTruthy();
    expect(Buffer.from(embedded![1], 'base64').toString('utf8')).toBe(patchScript);
    // Command-line overrides apply to CapApp-SPM too; keep them off archive.
    const archiveInvocation = workflow.match(
      /xcodebuild\s+\\\n(?:[^\n]*\\\n)*[^\n]*\barchive\b/,
    )?.[0];
    expect(archiveInvocation).toBeTruthy();
    expect(archiveInvocation).not.toMatch(/CODE_SIGN_STYLE=/);
    expect(archiveInvocation).not.toMatch(/CODE_SIGN_IDENTITY=/);
    expect(archiveInvocation).not.toMatch(/PROVISIONING_PROFILE_SPECIFIER=/);
    expect(archiveInvocation).not.toMatch(/DEVELOPMENT_TEAM=/);
    expect(archiveInvocation).not.toMatch(/-allowProvisioningUpdates\b/);
  });

  it('always cleans up keychain, profile, and key files without printing secrets', () => {
    expect(workflow).toMatch(
      /name:\s*Clean up signing materials\n\s+if:\s*always\(\)\s*&&\s*steps\.secrets\.outputs\.skip\s*!=\s*'true'/,
    );
    expect(workflow).toContain('security delete-keychain');
    expect(workflow).toContain('Signing materials cleaned up');
    expect(workflow).toContain('Never echo secrets');
    expect(workflow).toContain('patch-app-signing.py');
    // Must not dump secret env values into logs.
    expect(workflow).not.toMatch(/echo\s+"\$\{?APPLE_DISTRIBUTION_CERTIFICATE/);
    expect(workflow).not.toMatch(/echo\s+"\$\{?APPLE_PROVISIONING_PROFILE_BASE64/);
    expect(workflow).not.toMatch(/echo\s+"\$\{?APP_STORE_CONNECT_API_KEY_P8/);
    expect(workflow).not.toMatch(/echo\s+"\$\{?KEYCHAIN_PASSWORD/);
  });

  it('guards report_xcode_failure against set -euo pipefail and SIGPIPE from grep|head', () => {
    const fn = workflow.match(/report_xcode_failure\(\)\s*\{[\s\S]*?\n {10}\}/)?.[0];
    expect(fn).toBeTruthy();
    expect(fn).toContain('set +e');
    expect(fn).toContain('set +o pipefail');
    expect(fn).toMatch(/summary="\$\([\s\S]*?\)" \|\| true/);
    expect(fn).toContain('::error::');
  });

  it('prioritizes error: lines in report_xcode_failure before broader signing noise', () => {
    const fn = workflow.match(/report_xcode_failure\(\)\s*\{[\s\S]*?\n {10}\}/)?.[0];
    expect(fn).toBeTruthy();
    const firstGrep = fn!.indexOf("grep -E 'error:'");
    const broaderGrep = fn!.search(
      /grep -E 'Provisioning\|CodeSign\|codesign\|signing identity\|certificate\|Unable to log in'/,
    );
    expect(firstGrep).toBeGreaterThan(-1);
    expect(broaderGrep).toBeGreaterThan(firstGrep);
    expect(fn).toContain('Prefer real compiler/signing diagnostics (error:)');
  });

  it('does not use defer as a Swift identifier in ios/App/App sources', () => {
    const appDir = join(root, 'ios/App/App');
    const swiftFiles = readdirSync(appDir).filter((name) => name.endsWith('.swift'));
    expect(swiftFiles.length).toBeGreaterThan(0);
    for (const name of swiftFiles) {
      const source = readFileSync(join(appDir, name), 'utf8');
      expect(source, name).not.toMatch(DEFER_AS_IDENTIFIER);
    }
    const plugin = read('ios/App/App/RemoteShellPlugin.swift');
    expect(plugin).toContain('case passthrough');
    expect(plugin).toContain('CAPPluginMethod(name: "prepare"');
    expect(plugin).toContain('CAPPluginMethod(name: "load"');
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
