/**
 * Dashboard background images.
 * One image per orientation slot (landscape, portrait) under
 * data/background-image/<slot>. Settings store only the ids, so every paired
 * screen shows the same pictures.
 */
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { TYPES, sniff } = require('./kid-photos.cjs');

/** The browser downscales to 2560 px before upload, which lands well under this. */
const MAX_BYTES = 2.5 * 1024 * 1024;
const SLOTS = ['landscape', 'portrait'];

function slotDir(dataDir, slot) {
  return path.join(dataDir, 'background-image', slot);
}

function httpError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function assertId(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id)) throw httpError('invalid id', 400);
}

function normalizeSlot(slot) {
  if (slot === undefined || slot === null || slot === '') return 'landscape';
  if (!SLOTS.includes(slot)) throw httpError('invalid slot', 400);
  return slot;
}

/** Files in one slot, as { id, ext, contentType, slot }. Unknown names are ignored. */
async function listSlot(dataDir, slot) {
  let names;
  try {
    names = await fsp.readdir(slotDir(dataDir, slot));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const byExt = Object.fromEntries(Object.entries(TYPES).map(([type, ext]) => [ext, type]));
  return names.flatMap((name) => {
    const match = /^([a-f0-9]{16})\.([a-z]+)$/.exec(name);
    if (!match || !byExt[match[2]]) return [];
    return [{ id: match[1], ext: match[2], contentType: byExt[match[2]], slot }];
  });
}

async function findImage(dataDir, id) {
  for (const slot of SLOTS) {
    const file = (await listSlot(dataDir, slot)).find((entry) => entry.id === id);
    if (file) return file;
  }
  return null;
}

/** Save a new background for a slot and remove that slot's previous image. */
async function saveBackgroundImage(dataDir, { contentType, data, slot }) {
  const target = normalizeSlot(slot);
  const ext = TYPES[contentType];
  if (!ext) throw httpError('unsupported type', 415);
  if (typeof data !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(data)) throw httpError('invalid image', 400);
  const buffer = Buffer.from(data, 'base64');
  if (buffer.length > MAX_BYTES) throw httpError('too large', 413);
  if (buffer.length === 0 || !sniff(contentType, buffer)) throw httpError('invalid image', 400);
  const previous = await listSlot(dataDir, target);
  const id = crypto.randomBytes(8).toString('hex');
  const dir = slotDir(dataDir, target);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, `${id}.${ext}`), buffer);
  await Promise.all(previous.map((file) => fsp.rm(path.join(dir, `${file.id}.${file.ext}`), { force: true })));
  return { id, contentType, slot: target };
}

async function readBackgroundImage(dataDir, id) {
  assertId(id);
  const file = await findImage(dataDir, id);
  if (!file) return null;
  try {
    const body = await fsp.readFile(path.join(slotDir(dataDir, file.slot), `${file.id}.${file.ext}`));
    return { contentType: file.contentType, body };
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function deleteBackgroundImage(dataDir, id) {
  assertId(id);
  const file = await findImage(dataDir, id);
  if (!file) return false;
  await fsp.rm(path.join(slotDir(dataDir, file.slot), `${file.id}.${file.ext}`), { force: true });
  return true;
}

module.exports = {
  MAX_BYTES,
  SLOTS,
  saveBackgroundImage,
  readBackgroundImage,
  deleteBackgroundImage,
};
