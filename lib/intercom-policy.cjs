'use strict';

/**
 * Per-device Pop In allow-list.
 *
 * Pop In (auto-connect, like Alexa Drop In) is off until the target device
 * has explicitly listed the caller. An empty list is the default. The list
 * is the camera owner's opt-in: a paired device may edit only its own list.
 * Home Assistant ingress may edit any paired device's list. Access tokens
 * may not edit or read lists.
 *
 * The file stores device ids only. SDP and ICE never belong here.
 */

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const POLICY_FILE = 'intercom-pop-in.json';
const DEVICE_ID_RE = /^[a-f0-9]{32}$/;
const MAX_ALLOW = 32;

function createPopInPolicy(options = {}) {
  const dataDir = options.dataDir;
  const filePath = path.join(dataDir, POLICY_FILE);
  let devices = new Map();

  async function load() {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      const source = parsed && typeof parsed.devices === 'object' && parsed.devices && !Array.isArray(parsed.devices)
        ? parsed.devices
        : {};
      const next = new Map();
      for (const [id, list] of Object.entries(source)) {
        const cleaned = cleanList(id, list);
        if (cleaned.length > 0) next.set(id, cleaned);
      }
      devices = next;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.warn(`[beacon] intercom pop-in list could not be read: ${err.message}`);
      }
      devices = new Map();
    }
  }

  function allows(callerId, targetId) {
    const list = devices.get(targetId);
    return Array.isArray(list) && list.includes(callerId);
  }

  function allowFrom(targetId) {
    const list = devices.get(targetId);
    return list ? list.slice() : [];
  }

  async function setAllowFrom(targetId, requested) {
    const cleaned = cleanList(targetId, requested);
    if (!DEVICE_ID_RE.test(targetId)) return { ok: false, error: 'invalid_device' };
    if (!Array.isArray(requested)) return { ok: false, error: 'invalid_message' };
    if (requested.length > MAX_ALLOW) return { ok: false, error: 'invalid_message' };
    for (const id of requested) {
      if (typeof id !== 'string' || !DEVICE_ID_RE.test(id) || id === targetId) {
        return { ok: false, error: 'invalid_device' };
      }
    }
    if (cleaned.length === 0) devices.delete(targetId);
    else devices.set(targetId, cleaned);
    await save();
    return { ok: true, allowFrom: cleaned.slice() };
  }

  async function forget(deviceId) {
    let changed = false;
    if (devices.delete(deviceId)) changed = true;
    for (const id of [...devices.keys()]) {
      const list = devices.get(id) || [];
      const filtered = list.filter((item) => item !== deviceId);
      if (filtered.length === list.length) continue;
      changed = true;
      if (filtered.length === 0) devices.delete(id);
      else devices.set(id, filtered);
    }
    if (changed) await save();
  }

  function cleanList(targetId, requested) {
    if (!DEVICE_ID_RE.test(targetId) || !Array.isArray(requested)) return [];
    const next = [];
    for (const id of requested) {
      if (typeof id !== 'string' || !DEVICE_ID_RE.test(id) || id === targetId || next.includes(id)) continue;
      next.push(id);
      if (next.length >= MAX_ALLOW) break;
    }
    return next;
  }

  async function save() {
    const body = { devices: {} };
    for (const [id, list] of devices) {
      if (!DEVICE_ID_RE.test(id)) continue;
      body.devices[id] = list.filter((item) => DEVICE_ID_RE.test(item) && item !== id);
    }
    await atomicWriteJson(filePath, body);
  }

  return { load, allows, allowFrom, setAllowFrom, forget, filePath };
}

async function atomicWriteJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(tmp, filePath);
  try { await fs.chmod(filePath, 0o600); } catch { /* some mounts ignore this */ }
}

module.exports = {
  DEVICE_ID_RE,
  MAX_ALLOW,
  POLICY_FILE,
  createPopInPolicy,
};
