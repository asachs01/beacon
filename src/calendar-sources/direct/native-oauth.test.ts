import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyGoogleOauthSchemes, googleReversedClientScheme } from '../../../scripts/apply-google-oauth-schemes.mjs';

const root = join(import.meta.dirname, '../../..');

describe('native calendar HTTP and OAuth scheme', () => {
  it('sends PROPFIND and REPORT without following redirects', () => {
    const android = readFileSync(join(root, 'android/app/src/main/java/com/sachshaus/beacon/DirectHttpPlugin.java'), 'utf8');
    const methods = readFileSync(join(root, 'android/app/src/main/java/com/sachshaus/beacon/DirectHttpMethods.java'), 'utf8');
    const ios = readFileSync(join(root, 'ios/App/App/DirectHttpPlugin.swift'), 'utf8');
    expect(methods).toContain('"PROPFIND"');
    expect(methods).toContain('"REPORT"');
    expect(android).toContain('followRedirects(false)');
    expect(android).toContain('followSslRedirects(false)');
    expect(android).toContain('https://');
    expect(android).toContain('responseType');
    expect(android).toContain('base64');
    expect(ios).toContain('PROPFIND');
    expect(ios).toContain('base64EncodedString');
    expect(ios).toContain('REPORT');
    expect(ios).toContain('completionHandler(nil)');
    expect(ios).toContain('https');
  });

  it('resumes OAuth from the Capacitor launch URL used by UIScene forwarding', () => {
    const oauth = readFileSync(join(root, 'src/calendar-sources/direct/oauth.ts'), 'utf8');
    const hook = readFileSync(join(root, 'src/hooks/useDirectCalendars.ts'), 'utf8');
    expect(oauth).toContain('App.getLaunchUrl');
    expect(oauth).toContain("App.addListener('appUrlOpen'");
    expect(oauth).toContain("vaultSet('oauth.pending'");
    expect(oauth).toContain('oauthRedirectMatches');
    expect(hook).toContain('resumePendingOAuth');
    expect(hook).toContain('appUrlOpen');
  });

  it('derives the Google URL scheme from the client ID and leaves it empty otherwise', () => {
    expect(googleReversedClientScheme('')).toBeNull();
    expect(googleReversedClientScheme('123-abc.apps.googleusercontent.com')).toBe(
      'com.googleusercontent.apps.123-abc',
    );
    const dir = mkdtempSync(join(tmpdir(), 'beacon-oauth-'));
    const plist = join(dir, 'Info.plist');
    const manifest = join(dir, 'AndroidManifest.xml');
    writeFileSync(plist, '<plist><!-- BEACON_GOOGLE_OAUTH_SCHEME -->\n<!-- /BEACON_GOOGLE_OAUTH_SCHEME --></plist>');
    writeFileSync(manifest, '<manifest><!-- BEACON_GOOGLE_OAUTH_SCHEME -->\n<!-- /BEACON_GOOGLE_OAUTH_SCHEME --></manifest>');
    applyGoogleOauthSchemes({
      iosClientId: '123-abc.apps.googleusercontent.com',
      androidClientId: '456-def.apps.googleusercontent.com',
      infoPlistPath: plist,
      manifestPath: manifest,
    });
    expect(readFileSync(plist, 'utf8')).toContain('com.googleusercontent.apps.123-abc');
    expect(readFileSync(manifest, 'utf8')).toContain('com.googleusercontent.apps.456-def');
    applyGoogleOauthSchemes({
      iosClientId: '',
      androidClientId: '',
      infoPlistPath: plist,
      manifestPath: manifest,
    });
    expect(readFileSync(plist, 'utf8')).not.toContain('com.googleusercontent.apps.');
    expect(readFileSync(manifest, 'utf8')).not.toContain('intent-filter');
  });
});
