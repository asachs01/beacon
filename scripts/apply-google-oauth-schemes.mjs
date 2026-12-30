#!/usr/bin/env node
/**
 * Write the Google OAuth URL scheme from the build-time client IDs.
 * Empty client IDs leave the native projects without a Google scheme.
 * Enabling Google later is an env change; Info.plist and the manifest
 * do not need a manual edit.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SUFFIX = '.apps.googleusercontent.com';
const MARK_START = '<!-- BEACON_GOOGLE_OAUTH_SCHEME -->';
const MARK_END = '<!-- /BEACON_GOOGLE_OAUTH_SCHEME -->';

export function googleReversedClientScheme(clientId) {
  const trimmed = (clientId || '').trim();
  if (!trimmed.endsWith(SUFFIX)) return null;
  const prefix = trimmed.slice(0, -SUFFIX.length);
  if (!/^[A-Za-z0-9._-]+$/.test(prefix)) return null;
  return `com.googleusercontent.apps.${prefix}`;
}

function replaceMarked(source, block) {
  const start = source.indexOf(MARK_START);
  const end = source.indexOf(MARK_END);
  if (start === -1 || end === -1 || end < start) {
    throw new Error('google_oauth_scheme_markers_missing');
  }
  return source.slice(0, start) + MARK_START + '\n' + block + MARK_END + source.slice(end + MARK_END.length);
}

export function applyGoogleOauthSchemes({
  iosClientId = process.env.VITE_GOOGLE_IOS_CLIENT_ID || '',
  androidClientId = process.env.VITE_GOOGLE_ANDROID_CLIENT_ID || '',
  infoPlistPath = join(root, 'ios/App/App/Info.plist'),
  manifestPath = join(root, 'android/app/src/main/AndroidManifest.xml'),
} = {}) {
  const iosScheme = googleReversedClientScheme(iosClientId);
  const androidScheme = googleReversedClientScheme(androidClientId);

  const plist = readFileSync(infoPlistPath, 'utf8');
  const plistBlock = iosScheme
    ? `\t\t<dict>\n\t\t\t<key>CFBundleURLName</key>\n\t\t\t<string>com.sachshaus.beacon.google</string>\n\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>\n\t\t\t\t<string>${iosScheme}</string>\n\t\t\t</array>\n\t\t</dict>\n`
    : '';
  writeFileSync(infoPlistPath, replaceMarked(plist, plistBlock));

  const manifest = readFileSync(manifestPath, 'utf8');
  const manifestBlock = androidScheme
    ? `            <intent-filter>\n                <action android:name="android.intent.action.VIEW" />\n                <category android:name="android.intent.category.DEFAULT" />\n                <category android:name="android.intent.category.BROWSABLE" />\n                <data android:scheme="${androidScheme}" android:path="/oauth2redirect" />\n            </intent-filter>\n`
    : '';
  writeFileSync(manifestPath, replaceMarked(manifest, manifestBlock));

  return { iosScheme, androidScheme };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const applied = applyGoogleOauthSchemes();
  console.log(
    `Google OAuth schemes: ios=${applied.iosScheme || '(hidden)'} android=${applied.androidScheme || '(hidden)'}`,
  );
}
