'use strict';

/**
 * Per-screen Pop In and Call settings, stored on the Beacon add-on.
 *
 * The add-on is the source of truth. A screen cannot invent these values
 * in the client. Defaults, until someone saves a change:
 *   allowPopIn    false  — Pop In is off
 *   cameraEnabled true   — answered calls may send video; the device cover and OS permission still gate the camera
 *   kid            false  — a normal screen, not a kid screen
 *   showCallButton true   — the Call button shows when another screen can be called
 *
 * Camera off blocks Pop In and video even when Allow Pop In is on.
 * Only an explicit cameraEnabled false turns the camera off.
 * A kid screen may receive a Pop In and may place a Call. It cannot start
 * a Pop In. That rule is enforced by the signaling hub, not by this file.
 *
 * The file stores booleans and device ids only. SDP and ICE never belong here.
 */

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const POLICY_FILE = 'intercom-screens.json';
const DEVICE_ID_RE = /^[a-f0-9]{32}$/;
const SCREEN_KEYS = ['allowPopIn', 'cameraEnabled', 'kid', 'showCallButton'];

function defaultScreen() {
  return { allowPopIn: false, cameraEnabled: true, kid: false, showCallButton: true };
}

function normalizeScreen(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    allowPopIn: source.allowPopIn === true,
    // Missing or non-boolean values stay on. Only an explicit false closes the camera.
    cameraEnabled: source.cameraEnabled !== false,
    kid: source.kid === true,
    // Missing or non-boolean values stay on. Only an explicit false hides the button.
    showCallButton: source.showCallButton !== false,
  };
}

function isDefaultScreen(screen) {
  return screen.allowPopIn === false
    && screen.cameraEnabled !== false
    && screen.kid === false
    && screen.showCallButton !== false;
}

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
      for (const [id, value] of Object.entries(source)) {
        if (!DEVICE_ID_RE.test(id)) continue;
        const screen = readStored(value);
        if (screen) next.set(id, screen);
      }
      devices = next;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.warn(`[beacon] intercom screen settings could not be read: ${err.message}`);
      }
      devices = new Map();
    }
  }

  function screen(deviceId) {
    if (!DEVICE_ID_RE.test(deviceId || '')) return defaultScreen();
    const stored = devices.get(deviceId);
    return stored ? { ...stored } : defaultScreen();
  }

  async function update(deviceId, patch) {
    if (!DEVICE_ID_RE.test(deviceId || '')) return { ok: false, error: 'invalid_device' };
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return { ok: false, error: 'invalid_message' };
    }
    const next = screen(deviceId);
    let changed = false;
    for (const key of SCREEN_KEYS) {
      if (patch[key] === undefined) continue;
      if (typeof patch[key] !== 'boolean') return { ok: false, error: 'invalid_message' };
      next[key] = patch[key];
      changed = true;
    }
    if (!changed) return { ok: false, error: 'invalid_message' };
    if (isDefaultScreen(next)) devices.delete(deviceId);
    else devices.set(deviceId, next);
    await save();
    return { ok: true, screen: { ...next } };
  }

  async function forget(deviceId) {
    if (!devices.delete(deviceId)) return;
    await save();
  }

  async function save() {
    const body = { devices: {} };
    for (const [id, value] of devices) {
      if (!DEVICE_ID_RE.test(id) || isDefaultScreen(value)) continue;
      const stored = {
        allowPopIn: value.allowPopIn === true,
        kid: value.kid === true,
      };
      // The default is on, so the file records the flag only when this screen turns the camera off.
      if (value.cameraEnabled === false) stored.cameraEnabled = false;
      // The default is on, so the file records the flag only when this screen hides the button.
      if (value.showCallButton === false) stored.showCallButton = false;
      body.devices[id] = stored;
    }
    await atomicWriteJson(filePath, body);
  }

  return { load, screen, update, forget, filePath };
}

function readStored(value) {
  // An array is the old allow-list shape. It is not a screen record.
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const screen = normalizeScreen(value);
  return isDefaultScreen(screen) ? null : screen;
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
  POLICY_FILE,
  SCREEN_KEYS,
  createPopInPolicy,
  defaultScreen,
  normalizeScreen,
};
