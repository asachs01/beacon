import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

/**
 * Regression guards for the Capacitor 8.5+ UIScene migration required to build
 * with the iOS 27 SDK (Xcode 27 / ITMS-90725). Keep BeaconBridgeViewController
 * as the scene root, forward deep links via SceneDelegateProxy, and stay on
 * Capacitor 8.x with deployment target 15.0.
 */
describe('iOS UIScene / Xcode 27 migration', () => {
  const infoPlist = read('ios/App/App/Info.plist');
  const appDelegate = read('ios/App/App/AppDelegate.swift');
  const sceneDelegate = read('ios/App/App/SceneDelegate.swift');
  const bridge = read('ios/App/App/BeaconBridgeViewController.swift');
  const remoteShell = read('ios/App/App/RemoteShellPlugin.swift');
  const pbxproj = read('ios/App/App.xcodeproj/project.pbxproj');
  const packageSwift = read('ios/App/CapApp-SPM/Package.swift');
  const packageJson = read('package.json');
  const testflight = read('.github/workflows/ios-testflight.yml');
  const verify = read('.github/workflows/ios-xcode27-verify.yml');

  it('declares a UIApplicationSceneManifest without UISceneStoryboardFile', () => {
    expect(infoPlist).toContain('<key>UIApplicationSceneManifest</key>');
    expect(infoPlist).toContain('UISceneDelegateClassName');
    expect(infoPlist).toContain('$(PRODUCT_MODULE_NAME).SceneDelegate');
    // Key must stay absent (comments may still name it as a warning).
    expect(infoPlist).not.toMatch(/<key>UISceneStoryboardFile<\/key>/);
    expect(infoPlist).not.toMatch(/<key>UIMainStoryboardFile<\/key>/);
    expect(infoPlist).toContain('<key>UILaunchStoryboardName</key>');
  });

  it('ships SceneDelegate that roots BeaconBridgeViewController and proxies URLs', () => {
    expect(existsSync(join(root, 'ios/App/App/SceneDelegate.swift'))).toBe(true);
    expect(sceneDelegate).toContain('class SceneDelegate');
    expect(sceneDelegate).toContain('UIWindowSceneDelegate');
    expect(sceneDelegate).toContain('BeaconBridgeViewController()');
    expect(sceneDelegate).not.toMatch(/CAPBridgeViewController\(\)/);
    expect(sceneDelegate).toContain('SceneDelegateProxy.shared.scene');
    expect(sceneDelegate).toContain('openURLContexts');
    expect(sceneDelegate).toContain('continue userActivity');
    expect(pbxproj).toContain('SceneDelegate.swift in Sources');
  });

  it('wires AppDelegate configurationForConnecting to SceneDelegate', () => {
    expect(appDelegate).toContain('configurationForConnecting');
    expect(appDelegate).toContain('SceneDelegate.self');
    // Keep legacy ApplicationDelegateProxy hooks for non-scene cold paths.
    expect(appDelegate).toContain('ApplicationDelegateProxy.shared');
  });

  it('still registers RemoteShell on the custom bridge before first paint', () => {
    expect(bridge).toContain('class BeaconBridgeViewController: CAPBridgeViewController');
    expect(bridge).toContain('registerPluginInstance(RemoteShellPlugin())');
    expect(remoteShell).toContain('UIApplication.didBecomeActiveNotification');
    expect(remoteShell).toContain('CAPPluginMethod(name: "prepare"');
    expect(remoteShell).toContain('case passthrough');
  });

  it('stays on Capacitor 8.x with UIScene support (8.5+) and SPM 8.7.2', () => {
    expect(packageJson).toMatch(/"@capacitor\/core":\s*"\^8\./);
    expect(packageJson).toMatch(/"@capacitor\/ios":\s*"\^8\./);
    expect(packageJson).toMatch(/"@capacitor\/android":\s*"\^8\./);
    expect(packageJson).not.toMatch(/"@capacitor\/core":\s*"\^9\./);
    const coreRange = packageJson.match(/"@capacitor\/core":\s*"([^"]+)"/)?.[1] ?? '';
    // 8.5.0 introduced UIScene; pin floor via installed SPM exact version.
    expect(packageSwift).toContain('exact: "8.7.2"');
    expect(packageSwift).toContain('.iOS(.v15)');
    expect(coreRange.startsWith('^8.')).toBe(true);
  });

  it('keeps IPHONEOS_DEPLOYMENT_TARGET at 15.0', () => {
    const targets = [...pbxproj.matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([0-9.]+);/g)].map(
      (m) => m[1],
    );
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.every((t) => t === '15.0')).toBe(true);
  });

  it('pins stable Xcode 27.2 on the xcode-27 runner for TestFlight and verify jobs', () => {
    for (const workflow of [testflight, verify]) {
      expect(workflow).toContain('runs-on: xcode-27');
      expect(workflow).toContain(
        'DEVELOPER_DIR: /Applications/Xcode_27.2.app/Contents/Developer',
      );
      expect(workflow).toContain('expected="Xcode 27.2"');
      expect(workflow).not.toContain('Xcode_27.3_Release_Candidate');
      expect(workflow).not.toMatch(/runs-on:\s*macos-latest/);
    }
    expect(testflight).toContain('build=$((1000 + GITHUB_RUN_NUMBER))');
    expect(testflight).toContain('signingStyle string manual');
    expect(testflight).toContain('xcrun altool --upload-app');
    expect(verify).not.toContain('altool');
    expect(verify).not.toContain('upload-app');
    expect(verify).toContain('iphoneos27');
    expect(verify).toContain('simctl io');
    expect(verify).toContain('screenshot');
    expect(verify).toContain('python3 scripts/ios-pick-simulator.py');
    // simctl launch PIDs are host PIDs; spawn kill looks inside the simulator.
    expect(verify).toContain('kill -0 "$PID"');
    expect(verify).not.toContain('simctl spawn "$UDID" kill -0');
    expect(verify).toContain('UIKitApplication:${BUNDLE_ID}');
    expect(verify).not.toMatch(/^<\?xml\b/m);
  });

  it('scopes the Xcode 27 verify workflow with path filters', () => {
    expect(verify).toContain('pull_request:');
    expect(verify).toContain('paths:');
    expect(verify).toContain("'ios/**'");
    expect(verify).toContain("'android/**'");
    expect(verify).toContain("'package.json'");
    expect(verify).toContain("'src/native/device-calendar*.ts'");
    expect(verify).toContain("'.github/workflows/ios-xcode27-verify.yml'");
    expect(verify).toContain("'.github/workflows/ci.yml'");
    expect(existsSync(join(root, 'scripts/ios-pick-simulator.py'))).toBe(true);
  });
});
