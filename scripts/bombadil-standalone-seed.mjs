/**
 * Pair a fresh standalone Beacon server (no HA_URL / HA_TOKEN) and seed enough
 * family + chore data for the nightly Bombadil standalone job.
 *
 * Prints JSON to stdout:
 *   { "ok": true, "token": "...", "baseUrl": "http://127.0.0.1:4174" }
 *
 * The token is returned once; callers should mask it in CI logs.
 *
 * Usage (server already listening):
 *   node scripts/bombadil-standalone-seed.mjs --base-url=http://127.0.0.1:4174
 *
 * Env:
 *   BOMBADIL_BASE_URL — default http://127.0.0.1:4174
 *   BOMBADIL_PAIRING_CODE — optional; otherwise reads the server log file
 *   BOMBADIL_SERVER_LOG — path to server stdout capturing "Beacon pairing code:"
 *   BOMBADIL_DATA_DIR — optional; the server's BEACON_DATA directory. When set,
 *     one photo is written to its album cache so Photos shows the clock overlay.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { albumHash } = createRequire(import.meta.url)('../lib/google-photos-album.cjs');

export const STANDALONE_MEMBERS = [
  {
    id: 'aaron',
    name: 'Aaron',
    avatar: '👨',
    color: '#3b82f6',
    role: 'parent',
  },
  {
    id: 'meg',
    name: 'Meg',
    avatar: '👩',
    color: '#a855f7',
    role: 'parent',
  },
  {
    id: 'maya',
    name: 'Maya',
    avatar: '🧒',
    color: '#22c55e',
    role: 'child',
  },
];

export const STANDALONE_CHORES = [
  {
    id: 'chore-aaron-trash',
    name: 'Take out trash',
    assigned_to: ['aaron'],
    frequency: 'daily',
    value_cents: 0,
    icon: '🗑️',
  },
  {
    id: 'chore-meg-plants',
    name: 'Water the plants',
    assigned_to: ['meg'],
    frequency: 'daily',
    value_cents: 0,
    icon: '🌱',
  },
  {
    id: 'chore-maya-bed',
    name: 'Make the bed',
    assigned_to: ['maya'],
    frequency: 'daily',
    value_cents: 50,
    icon: '🛏️',
  },
  {
    id: 'chore-maya-dog',
    name: 'Feed the dog',
    assigned_to: ['maya'],
    frequency: 'daily',
    value_cents: 100,
    icon: '🐕',
  },
  // The fifth row reaches the Quick add button at 1280x800 (#425).
  {
    id: 'chore-maya-table',
    name: 'Set the table',
    assigned_to: ['maya'],
    frequency: 'daily',
    value_cents: 0,
    icon: '🍽️',
  },
];

/** Partial settings so the text-command control is visible without HA. */
export const STANDALONE_SETTINGS = {
  voiceButton: true,
  familyName: 'Bombadil Family',
};

export const STANDALONE_SETUP_CHECKLIST = {
  dismissed: true,
  active: false,
};

function parseArgs(argv) {
  const out = {
    baseUrl: process.env.BOMBADIL_BASE_URL || 'http://127.0.0.1:4174',
    pairingCode: process.env.BOMBADIL_PAIRING_CODE || '',
    serverLog: process.env.BOMBADIL_SERVER_LOG || '',
    dataDir: process.env.BOMBADIL_DATA_DIR || '',
    label: 'Bombadil Standalone',
  };
  for (const arg of argv) {
    if (arg.startsWith('--base-url=')) out.baseUrl = arg.slice('--base-url='.length);
    else if (arg.startsWith('--pairing-code=')) out.pairingCode = arg.slice('--pairing-code='.length);
    else if (arg.startsWith('--server-log=')) out.serverLog = arg.slice('--server-log='.length);
    else if (arg.startsWith('--data-dir=')) out.dataDir = arg.slice('--data-dir='.length);
    else if (arg.startsWith('--label=')) out.label = arg.slice('--label='.length);
  }
  return out;
}

export function pairingCodeFromLog(text) {
  const match = String(text || '').match(/Beacon pairing code:\s*(\d{6})/);
  return match ? match[1] : '';
}

async function waitForHealth(baseUrl, { timeoutMs = 60_000, intervalMs = 500, fetchImpl = fetch } = {}) {
  const started = Date.now();
  let lastErr = '';
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetchImpl(`${baseUrl}/health`);
      if (res.ok) return;
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = String(err?.message || err);
    }
    await delay(intervalMs);
  }
  throw new Error(`Beacon health check failed at ${baseUrl}: ${lastErr}`);
}

async function resolvePairingCode({ pairingCode, serverLog, baseUrl }) {
  if (pairingCode) return pairingCode;
  if (serverLog && existsSync(serverLog)) {
    const fromFile = pairingCodeFromLog(readFileSync(serverLog, 'utf8'));
    if (fromFile) return fromFile;
  }
  // Poll the log briefly if it was empty at first read.
  if (serverLog) {
    const started = Date.now();
    while (Date.now() - started < 20_000) {
      if (existsSync(serverLog)) {
        const code = pairingCodeFromLog(readFileSync(serverLog, 'utf8'));
        if (code) return code;
      }
      await delay(250);
    }
  }
  throw new Error(
    `No pairing code. Pass --pairing-code or --server-log (looked for Beacon pairing code near ${baseUrl}).`,
  );
}

async function putJson(baseUrl, token, key, value, fetchImpl = fetch) {
  const res = await fetchImpl(`${baseUrl}/beacon-data/${key}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(value),
  });
  if (!res.ok) {
    throw new Error(`PUT ${key} failed: ${res.status} ${await res.text()}`);
  }
}

/**
 * Photo Frame has nothing to show without Home Assistant or a shared album, so
 * write one photo into the album cache the server already reads (#377).
 */
export function seedStandalonePhoto(dataDir) {
  const url = 'https://photos.app.goo.gl/bombadilSeed';
  const hash = albumHash(url);
  const file = 'bombadil-seed.png';
  const cacheDir = path.join(dataDir, 'photo-cache', 'google');
  mkdirSync(path.join(cacheDir, hash), { recursive: true });
  copyFileSync(path.join(root, 'beacon', 'icon.png'), path.join(cacheDir, hash, file));
  writeFileSync(path.join(cacheDir, 'index.json'), JSON.stringify({
    urls: [url],
    albums: {
      [hash]: { url, title: null, files: [file], lastSuccess: '2026-01-01T00:00:00.000Z', lastError: null },
    },
  }));
}

/**
 * Pair + seed. Exported for unit tests with a custom fetch.
 */
export async function seedStandaloneBombadil(options = {}) {
  const baseUrl = String(options.baseUrl || 'http://127.0.0.1:4174').replace(/\/$/, '');
  const label = options.label || 'Bombadil Standalone';
  const fetchImpl = options.fetchImpl || fetch;

  if (!options.skipHealth) {
    await waitForHealth(baseUrl, { fetchImpl });
  }

  const pairingCode = options.pairingCode
    || await resolvePairingCode({
      pairingCode: '',
      serverLog: options.serverLog,
      baseUrl,
    });

  const pairRes = await fetchImpl(`${baseUrl}/beacon-auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: pairingCode, label }),
  });
  const pairBody = await pairRes.json().catch(() => ({}));
  if (!pairRes.ok || !pairBody?.token) {
    throw new Error(`Pairing failed: ${pairRes.status} ${JSON.stringify(pairBody)}`);
  }
  const token = String(pairBody.token);

  await putJson(baseUrl, token, 'beacon_family_members', STANDALONE_MEMBERS, fetchImpl);
  await putJson(baseUrl, token, 'beacon_chores', STANDALONE_CHORES, fetchImpl);
  await putJson(baseUrl, token, 'beacon_setup_checklist', STANDALONE_SETUP_CHECKLIST, fetchImpl);
  // PUT /beacon-data/:key replaces the whole JSON document. This is intentional:
  // STANDALONE_SETTINGS is a complete seed object, not a patch merge.
  await putJson(baseUrl, token, 'beacon-settings', STANDALONE_SETTINGS, fetchImpl);

  if (options.dataDir) seedStandalonePhoto(options.dataDir);

  return { ok: true, token, baseUrl, pairingCode, memberCount: STANDALONE_MEMBERS.length };
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const result = await seedStandaloneBombadil({
    baseUrl: args.baseUrl,
    pairingCode: args.pairingCode || undefined,
    serverLog: args.serverLog || undefined,
    dataDir: args.dataDir || undefined,
    label: args.label,
  });
  // Token is secret; callers mask it. Still print structured JSON for the workflow.
  process.stdout.write(`${JSON.stringify({ ok: true, token: result.token, baseUrl: result.baseUrl })}\n`);
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
