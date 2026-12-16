/**
 * Write the release version.json from `aapt dump badging` of the APK
 * that was just built.
 *
 * versionCode, versionName, and minSdk are taken from that badging output.
 * This script does not derive a versionCode from the version name or the
 * git tag. Gradle still stamps the APK; the release workflow passes those
 * Gradle inputs back as --expect-version-code and --expect-version-name,
 * and the write fails if the APK disagrees.
 *
 * Immortal's store (versionUrl) reads only the numeric versionCode field.
 * The other fields are for humans and other clients.
 *
 *   node scripts/write-android-version-json.mjs \
 *     --badging badging.txt \
 *     --sha256 <64 hex chars> \
 *     --apk-url https://github.com/asachs01/beacon/releases/download/v1.65.1/beacon-v1.65.1.apk \
 *     --released-at 2026-12-13T15:20:00Z \
 *     --expect-version-code 1065001 \
 *     --expect-version-name 1.65.1 \
 *     --out version.json
 *
 *   node scripts/write-android-version-json.mjs --self-test
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KNOWN_ARGS = new Set([
  'badging',
  'sha256',
  'apk-url',
  'released-at',
  'expect-version-code',
  'expect-version-name',
  'out',
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/** Non-negative integer as Android and JSON will store it. */
export function parseAndroidInt(value, label) {
  const text = String(value).trim();
  if (!/^[0-9]+$/.test(text)) {
    throw new Error(`${label} must be a non-negative integer, got ${JSON.stringify(value)}`);
  }
  const number = Number(text);
  if (!Number.isSafeInteger(number) || String(number) !== text) {
    throw new Error(`${label} is not a safe integer: ${text}`);
  }
  return number;
}

/**
 * `sdkVersion` in badging output is the APK minSdk. `targetSdkVersion` is
 * a different line and is ignored.
 */
export function parseBadging(text) {
  const pkgLine = /^package:.*$/m.exec(text);
  if (!pkgLine) throw new Error('aapt badging output has no package line');
  const versionCode = /(?:^|\s)versionCode='([0-9]+)'/.exec(pkgLine[0]);
  const versionName = /(?:^|\s)versionName='([^']*)'/.exec(pkgLine[0]);
  const sdk = /^sdkVersion:'([0-9]+)'/m.exec(text);
  if (!versionCode) throw new Error('aapt badging output has no versionCode');
  if (!versionName || versionName[1].length === 0) {
    throw new Error('aapt badging output has no versionName');
  }
  if (!sdk) throw new Error('aapt badging output has no sdkVersion (minSdk)');
  return {
    versionCode: versionCode[1],
    versionName: versionName[1],
    minSdk: sdk[1],
  };
}

export function createVersionManifest(input) {
  const versionCode = parseAndroidInt(input.versionCode, 'versionCode');
  const minSdk = parseAndroidInt(input.minSdk, 'minSdk');
  const versionName = String(input.versionName ?? '');
  if (versionName.length === 0) throw new Error('versionName is empty');

  const sha256 = String(input.sha256 ?? '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha256)) {
    throw new Error(`sha256 must be 64 hex characters, got ${JSON.stringify(input.sha256)}`);
  }

  const apkUrl = String(input.apkUrl ?? '');
  if (!apkUrl.startsWith('https://') || /\s/.test(apkUrl)) {
    throw new Error(`apkUrl must be an https URL, got ${JSON.stringify(apkUrl)}`);
  }

  const releasedAt = String(input.releasedAt ?? '');
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(releasedAt) ||
    Number.isNaN(Date.parse(releasedAt))
  ) {
    throw new Error(`releasedAt must be a UTC ISO-8601 timestamp, got ${JSON.stringify(releasedAt)}`);
  }

  if (input.expectVersionCode !== undefined) {
    const expected = parseAndroidInt(input.expectVersionCode, 'expectVersionCode');
    if (expected !== versionCode) {
      throw new Error(
        `APK versionCode ${versionCode} does not match the versionCode passed to Gradle (${expected})`,
      );
    }
  }
  if (input.expectVersionName !== undefined) {
    if (input.expectVersionName === '') throw new Error('expectVersionName is empty');
    if (input.expectVersionName !== versionName) {
      throw new Error(
        `APK versionName ${JSON.stringify(versionName)} does not match the versionName passed to Gradle (${JSON.stringify(input.expectVersionName)})`,
      );
    }
  }

  return { versionCode, versionName, apkUrl, sha256, minSdk, releasedAt };
}

export function serializeVersionManifest(manifest) {
  return `${JSON.stringify(
    {
      versionCode: manifest.versionCode,
      versionName: manifest.versionName,
      apkUrl: manifest.apkUrl,
      sha256: manifest.sha256,
      minSdk: manifest.minSdk,
      releasedAt: manifest.releasedAt,
    },
    null,
    2,
  )}\n`;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument ${arg}`);
    const key = arg.slice(2);
    if (!KNOWN_ARGS.has(key)) throw new Error(`Unknown argument --${key}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Missing value for --${key}`);
    args[key] = value;
    i += 1;
  }
  return args;
}

function requireArg(args, name) {
  const value = args[name];
  if (value === undefined || value === '') throw new Error(`Missing --${name}`);
  return value;
}

export function writeVersionJsonFromBadging(options) {
  const parsed = parseBadging(options.badgingText);
  const manifest = createVersionManifest({
    ...parsed,
    sha256: options.sha256,
    apkUrl: options.apkUrl,
    releasedAt: options.releasedAt,
    expectVersionCode: options.expectVersionCode,
    expectVersionName: options.expectVersionName,
  });
  return { manifest, json: serializeVersionManifest(manifest) };
}

function main(argv) {
  if (argv.includes('--self-test')) {
    selfTest();
    return;
  }
  const args = parseArgs(argv);
  const { json } = writeVersionJsonFromBadging({
    badgingText: readFileSync(requireArg(args, 'badging'), 'utf8'),
    sha256: requireArg(args, 'sha256'),
    apkUrl: requireArg(args, 'apk-url'),
    releasedAt: requireArg(args, 'released-at'),
    expectVersionCode: args['expect-version-code'],
    expectVersionName: args['expect-version-name'],
  });
  writeFileSync(requireArg(args, 'out'), json);
}

const SAMPLE_BADGING = `package: name='com.sachshaus.beacon' versionCode='1065001' versionName='1.65.1' platformBuildVersionName='16' platformBuildVersionCode='36' compileSdkVersion='36' compileSdkVersionCodename='16'
sdkVersion:'24'
targetSdkVersion:'36'
uses-permission: name='android.permission.INTERNET'
`;

const SAMPLE_SHA = 'ab'.repeat(32);
const SAMPLE_URL = 'https://github.com/asachs01/beacon/releases/download/v1.65.1/beacon-v1.65.1.apk';
const SAMPLE_RELEASED_AT = '2026-12-13T15:20:00Z';

function selfTest() {
  const parsed = parseBadging(SAMPLE_BADGING);
  assert(parsed.versionCode === '1065001', `versionCode digits, got ${parsed.versionCode}`);
  assert(parsed.versionName === '1.65.1', `versionName, got ${parsed.versionName}`);
  assert(parsed.minSdk === '24', `minSdk must be sdkVersion 24, not targetSdk, got ${parsed.minSdk}`);

  // versionName 9.9.9 would be a different code if it were recomputed.
  // The APK's own versionCode is what gets published.
  const stamped = parseBadging(`package: name='com.sachshaus.beacon' versionCode='7' versionName='9.9.9'
sdkVersion:'24'
targetSdkVersion:'36'
`);
  assert(stamped.versionCode === '7', `versionCode must stay 7, got ${stamped.versionCode}`);
  assert(stamped.versionName === '9.9.9', 'versionName with extra digits must round-trip');

  const prerelease = parseBadging(`package: name='com.sachshaus.beacon' versionCode='1066000' versionName='1.66.0-rc.1'
sdkVersion:'24'
targetSdkVersion:'36'
`);
  assert(prerelease.versionName === '1.66.0-rc.1', 'prerelease versionName must round-trip');

  let missingSdk = false;
  try {
    parseBadging(`package: name='com.sachshaus.beacon' versionCode='1' versionName='1.0'
targetSdkVersion:'36'
`);
  } catch (error) {
    missingSdk = String(error.message).includes('sdkVersion');
  }
  assert(missingSdk, 'missing sdkVersion must fail');

  const { manifest, json } = writeVersionJsonFromBadging({
    badgingText: SAMPLE_BADGING,
    sha256: SAMPLE_SHA.toUpperCase(),
    apkUrl: SAMPLE_URL,
    releasedAt: SAMPLE_RELEASED_AT,
    expectVersionCode: '1065001',
    expectVersionName: '1.65.1',
  });
  assert(manifest.versionCode === 1065001, 'manifest versionCode');
  assert(manifest.minSdk === 24, 'manifest minSdk');
  assert(manifest.sha256 === SAMPLE_SHA, 'sha256 is stored lowercase');
  assert(manifest.apkUrl === SAMPLE_URL, 'apkUrl is the versioned asset URL');
  assert(manifest.releasedAt === SAMPLE_RELEASED_AT, 'releasedAt');

  const again = JSON.parse(json);
  assert(typeof again.versionCode === 'number', 'versionCode must be a JSON number');
  assert(typeof again.minSdk === 'number', 'minSdk must be a JSON number');
  assert(again.versionCode === 1065001, 'parsed versionCode');
  assert(!json.includes('"versionCode": "'), 'versionCode must not be a JSON string');
  const keys = Object.keys(again);
  assert(
    keys.join(',') === 'versionCode,versionName,apkUrl,sha256,minSdk,releasedAt',
    `field order, got ${keys.join(',')}`,
  );

  let mismatch = false;
  try {
    writeVersionJsonFromBadging({
      badgingText: SAMPLE_BADGING,
      sha256: SAMPLE_SHA,
      apkUrl: SAMPLE_URL,
      releasedAt: SAMPLE_RELEASED_AT,
      expectVersionCode: '1',
      expectVersionName: '1.65.1',
    });
  } catch (error) {
    mismatch = String(error.message).includes('does not match');
  }
  assert(mismatch, 'Gradle versionCode mismatch must fail');

  let badSha = false;
  try {
    createVersionManifest({
      versionCode: '1',
      versionName: '1.0',
      minSdk: '24',
      sha256: 'deadbeef',
      apkUrl: SAMPLE_URL,
      releasedAt: SAMPLE_RELEASED_AT,
    });
  } catch (error) {
    badSha = String(error.message).includes('sha256');
  }
  assert(badSha, 'short sha256 must fail');

  let badUrl = false;
  try {
    createVersionManifest({
      versionCode: '1',
      versionName: '1.0',
      minSdk: '24',
      sha256: SAMPLE_SHA,
      apkUrl: 'http://example.com/beacon.apk',
      releasedAt: SAMPLE_RELEASED_AT,
    });
  } catch (error) {
    badUrl = String(error.message).includes('apkUrl');
  }
  assert(badUrl, 'http apkUrl must fail');

  const dir = mkdtempSync(path.join(tmpdir(), 'beacon-version-json-'));
  const badgingPath = path.join(dir, 'badging.txt');
  const outPath = path.join(dir, 'version.json');
  writeFileSync(badgingPath, SAMPLE_BADGING);
  const script = fileURLToPath(import.meta.url);
  const ok = spawnSync(
    process.execPath,
    [
      script,
      '--badging',
      badgingPath,
      '--sha256',
      SAMPLE_SHA,
      '--apk-url',
      SAMPLE_URL,
      '--released-at',
      SAMPLE_RELEASED_AT,
      '--expect-version-code',
      '1065001',
      '--expect-version-name',
      '1.65.1',
      '--out',
      outPath,
    ],
    { encoding: 'utf8' },
  );
  assert(ok.status === 0, `CLI should succeed: ${ok.stderr}`);
  assert(readFileSync(outPath, 'utf8') === json, 'CLI output matches serializeVersionManifest');

  const rejectedPath = path.join(dir, 'rejected.json');
  const rejected = spawnSync(
    process.execPath,
    [
      script,
      '--badging',
      badgingPath,
      '--sha256',
      SAMPLE_SHA,
      '--apk-url',
      SAMPLE_URL,
      '--released-at',
      SAMPLE_RELEASED_AT,
      '--expect-version-code',
      '999',
      '--expect-version-name',
      '1.65.1',
      '--out',
      rejectedPath,
    ],
    { encoding: 'utf8' },
  );
  assert(rejected.status !== 0, 'CLI must exit non-zero when the APK code disagrees with Gradle');
  assert(!existsSync(rejectedPath), 'a failed write must not leave version.json behind');

  console.log('write-android-version-json self-test passed');
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
