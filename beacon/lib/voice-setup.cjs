'use strict';

/**
 * Voice setup for a signed-in Beacon session.
 *
 * The add-on does not mount or edit Home Assistant's config. Settings shows
 * the automation token and the sentence files, and the person copies them
 * into Home Assistant. The token is stored in Beacon's private data
 * directory so a later visit can show it again. It is not written to
 * secrets.yaml and it is not put in runtime-config.js.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const VOICE_TOKEN_FILE = 'voice-assist-token.json';
const VOICE_TOKEN_LABEL = 'Home Assistant voice';
const INCLUDE_LINE = 'intent_script: !include_dir_merge_named custom_intents';

const CATALOG = [
  {
    id: 'sentences-en',
    relativePath: 'custom_sentences/en/beacon.yaml',
    filename: 'beacon-en.yaml',
    destination: 'config/custom_sentences/en/beacon.yaml',
  },
  {
    id: 'sentences-de',
    relativePath: 'custom_sentences/de/beacon.yaml',
    filename: 'beacon-de.yaml',
    destination: 'config/custom_sentences/de/beacon.yaml',
  },
  {
    id: 'intents',
    relativePath: 'custom_intents/beacon.yaml',
    filename: 'beacon-intents.yaml',
    destination: 'config/custom_intents/beacon.yaml',
  },
];

function voiceRoots() {
  const roots = [];
  if (process.env.BEACON_VOICE_ROOT) roots.push(process.env.BEACON_VOICE_ROOT);
  roots.push(path.resolve(__dirname, '..'));
  return roots;
}

function catalogItem(id) {
  return CATALOG.find((item) => item.id === id) || null;
}

function resolveVoiceFile(id) {
  const item = catalogItem(id);
  if (!item) return null;
  for (const root of voiceRoots()) {
    const rootResolved = path.resolve(root);
    const full = path.resolve(rootResolved, item.relativePath);
    if (full !== rootResolved && !full.startsWith(`${rootResolved}${path.sep}`)) continue;
    try {
      if (!fs.statSync(full).isFile()) continue;
    } catch {
      continue;
    }
    return { ...item, path: full };
  }
  return null;
}

function listVoiceFiles() {
  return CATALOG.filter((item) => resolveVoiceFile(item.id)).map((item) => ({
    id: item.id,
    filename: item.filename,
    destination: item.destination,
  }));
}

function readVoiceFile(id) {
  const file = resolveVoiceFile(id);
  if (!file) return null;
  return {
    filename: file.filename,
    body: fs.readFileSync(file.path),
  };
}

function voiceSecretsLine(token) {
  const escaped = String(token).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `beacon_token: "Bearer ${escaped}"`;
}

let pending = null;

function ensureVoiceAssistToken(sessionStore, dataDir) {
  if (!pending) {
    pending = writeVoiceToken(sessionStore, dataDir).finally(() => {
      pending = null;
    });
  }
  return pending;
}

async function writeVoiceToken(sessionStore, dataDir) {
  await fsp.mkdir(dataDir, { recursive: true });
  const filePath = path.join(dataDir, VOICE_TOKEN_FILE);
  const existing = await readStoredToken(filePath);
  if (existing && sessionStore.verify(existing)) {
    return voicePayload(existing);
  }

  const created = await sessionStore.createSession(VOICE_TOKEN_LABEL, { kind: 'token' });
  const body = `${JSON.stringify({ token: created.token })}\n`;
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    await fsp.writeFile(tmp, body, { encoding: 'utf8', mode: 0o600 });
    await fsp.chmod(tmp, 0o600);
    await fsp.rename(tmp, filePath);
    try { await fsp.chmod(filePath, 0o600); } catch { /* some mounts ignore mode */ }
  } catch (err) {
    await fsp.unlink(tmp).catch(() => {});
    if (created.session && created.session.id) {
      await sessionStore.revoke(created.session.id);
    }
    throw err;
  }
  return voicePayload(created.token);
}

async function readStoredToken(filePath) {
  try {
    const parsed = JSON.parse(await fsp.readFile(filePath, 'utf8'));
    return parsed && typeof parsed.token === 'string' && parsed.token ? parsed.token : '';
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    return '';
  }
}

function voicePayload(token) {
  return {
    token,
    secretsLine: voiceSecretsLine(token),
    includeLine: INCLUDE_LINE,
    files: listVoiceFiles(),
  };
}

module.exports = {
  CATALOG,
  INCLUDE_LINE,
  VOICE_TOKEN_FILE,
  VOICE_TOKEN_LABEL,
  ensureVoiceAssistToken,
  listVoiceFiles,
  readVoiceFile,
  voiceSecretsLine,
};
