/**
 * Kid Display step and chore photos.
 * Image bytes live under data/kid-photos. The chore record stores only the id.
 */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const MAX_BYTES = 700 * 1024;
const TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function photoDir(dataDir) {
  return path.join(dataDir, 'kid-photos');
}

function indexPath(dataDir) {
  return path.join(photoDir(dataDir), 'index.json');
}

function assertId(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id)) {
    const error = new Error('invalid id');
    error.status = 400;
    throw error;
  }
}

async function readIndex(dataDir) {
  try {
    const raw = await fsp.readFile(indexPath(dataDir), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

function sniff(contentType, buffer) {
  if (contentType === 'image/png') return buffer[0] === 0x89 && buffer[1] === 0x50;
  if (contentType === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8;
  if (contentType === 'image/gif') return buffer.slice(0, 3).toString('ascii') === 'GIF';
  if (contentType === 'image/webp') return buffer.slice(0, 4).toString('ascii') === 'RIFF';
  return false;
}

async function saveKidPhoto(dataDir, { contentType, data }) {
  const ext = TYPES[contentType];
  if (!ext) {
    const error = new Error('unsupported type');
    error.status = 415;
    throw error;
  }
  if (typeof data !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(data)) {
    const error = new Error('invalid image');
    error.status = 400;
    throw error;
  }
  const buffer = Buffer.from(data, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_BYTES || !sniff(contentType, buffer)) {
    const error = new Error(buffer.length > MAX_BYTES ? 'too large' : 'invalid image');
    error.status = buffer.length > MAX_BYTES ? 413 : 400;
    throw error;
  }
  const id = crypto.randomBytes(8).toString('hex');
  const dir = photoDir(dataDir);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, `${id}.${ext}`), buffer);
  const index = await readIndex(dataDir);
  index[id] = contentType;
  await fsp.writeFile(indexPath(dataDir), JSON.stringify(index));
  return { id, contentType };
}

async function readKidPhoto(dataDir, id) {
  assertId(id);
  const index = await readIndex(dataDir);
  const contentType = index[id];
  const ext = TYPES[contentType];
  if (!ext) return null;
  try {
    const body = await fsp.readFile(path.join(photoDir(dataDir), `${id}.${ext}`));
    return { contentType, body };
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function deleteKidPhoto(dataDir, id) {
  assertId(id);
  const index = await readIndex(dataDir);
  const ext = TYPES[index[id]];
  if (!ext) return false;
  await fsp.rm(path.join(photoDir(dataDir), `${id}.${ext}`), { force: true });
  delete index[id];
  await fsp.writeFile(indexPath(dataDir), JSON.stringify(index));
  return true;
}

module.exports = {
  MAX_BYTES,
  TYPES,
  sniff,
  saveKidPhoto,
  readKidPhoto,
  deleteKidPhoto,
};
