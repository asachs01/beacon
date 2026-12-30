/**
 * Nightly / manual Playwright UI & setup audit against a fresh production
 * Beacon server (built dist/ + server.cjs) with an empty data directory.
 *
 * Usage (from repo root, after `npm run build`):
 *   node scripts/ui-audit.mjs
 *
 * Env:
 *   UI_AUDIT_PORT     — force Beacon HTTP port (default: ephemeral)
 *   UI_AUDIT_OUT      — artifact directory (default: artifacts/ui-audit)
 *   UI_AUDIT_BASE_URL — skip boot and audit an already-running server
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { WebSocketServer } from 'ws';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.env.UI_AUDIT_OUT || path.join(root, 'artifacts/ui-audit'));
const DIST = path.join(root, 'dist');

const VIEWPORTS = [
  { id: 'desktop-1280x800', width: 1280, height: 800 },
  { id: 'portal-mini-1024x600', width: 1024, height: 600 },
  { id: 'portal-mini-800x531', width: 800, height: 531 },
];

const THEMES = [
  { id: 'skylight', mode: 'light' },
  { id: 'midnight', mode: 'dark' },
];

const MAIN_VIEWS = [
  { id: 'dashboard', label: 'Dashboard', ready: () => '.dash-topbar-time, .dashboard-view, .beacon-main' },
  { id: 'calendar', label: 'Calendar', ready: () => '.week-calendar, .month-calendar, [data-calendar-view], .beacon-main h1' },
  { id: 'chores', label: 'Chores', readyText: /No chores assigned|No chores yet|\+ Add Chore/i },
  { id: 'meals', label: 'Meals', readyText: /Meal plan/i },
  { id: 'grocery', label: 'Lists', readyText: /No items yet|Add an item/i },
  { id: 'timer', label: 'Timer', readyText: /Start timer|Timers|Stopwatch/i },
];

const SETTINGS_SECTIONS = [
  { id: 'integrations', label: 'Integrations', ready: 'Integrations' },
  { id: 'family', label: 'Family Members', ready: 'Family Members' },
  { id: 'display', label: 'Display', ready: 'Display' },
];

const IGNORED_CONSOLE = [
  /Download the React DevTools/i,
  /\[beacon\].*home sensor/i,
  /Failed to load resource:.*favicon/i,
  /Failed to load resource:.*\/assets\//i,
  /net::ERR_CONNECTION_REFUSED/i,
  /WebSocket connection to .* failed/i,
  /Beacon: Failed to connect to Home Assistant/i,
];

const findings = [];
const screenshots = [];

/** First-run checklist modal that blocks the rest of the UI until skipped. */
export const SETUP_CHECKLIST_OVERLAY = '.setup-checklist-overlay';
export const SETUP_CHECKLIST_SKIP_NAME = 'Skip for now';

function finding(severity, check, message, details = {}) {
  findings.push({
    severity,
    check,
    message,
    ...details,
    at: new Date().toISOString(),
  });
}

function fail(check, message, details) {
  finding('error', check, message, details);
}

function warn(check, message, details) {
  finding('warning', check, message, details);
}

function shotName(...parts) {
  return `${parts.filter(Boolean).join('__').replace(/[^a-zA-Z0-9._-]+/g, '-')}.png`;
}

async function startDummyHa() {
  const hits = [];
  const server = createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    const url = req.url || '/';
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (url === '/api/' || url.startsWith('/api/?')) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Unauthorized' }));
      return;
    }
    if (url.startsWith('/api/states')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('[]');
      return;
    }
    if (url.startsWith('/api/calendars')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('[]');
      return;
    }
    if (url.startsWith('/api/services')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(String(raw)); } catch { return; }
        if (msg?.type === 'auth') {
          ws.send(JSON.stringify({ type: 'auth_ok' }));
          return;
        }
        if (msg?.type === 'subscribe_events' || msg?.type === 'get_states' || msg?.type === 'get_config') {
          ws.send(JSON.stringify({ id: msg.id, type: 'result', success: true, result: msg.type === 'get_states' ? [] : {} }));
        }
      });
      ws.send(JSON.stringify({ type: 'auth_required', ha_version: '2024.1.0' }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('dummy HA has no port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    hits,
    close: () => new Promise((resolve) => {
      wss.close();
      server.close(() => resolve());
    }),
  };
}

async function startBeacon({ dataDir, haUrl, portHint }) {
  if (!existsSync(DIST) || !existsSync(path.join(DIST, 'index.html'))) {
    throw new Error(`Missing production build at ${DIST}. Run npm run build first.`);
  }

  // server.cjs is the production server (CommonJS). Copy it with lib/ so the
  // audit matches how the add-on image and server vitest harness start Beacon.
  const runDir = mkdtempSync(path.join(tmpdir(), 'beacon-ui-audit-run-'));
  cpSync(path.join(root, 'server.cjs'), path.join(runDir, 'server.cjs'));
  cpSync(path.join(root, 'lib'), path.join(runDir, 'lib'), { recursive: true });

  const child = spawn(process.execPath, ['server.cjs'], {
    cwd: runDir,
    env: {
      ...process.env,
      BEACON_DATA: dataDir,
      BEACON_DIST: DIST,
      BEACON_PORT: String(portHint || 0),
      BEACON_DISABLE_JOBS: '1',
      SUPERVISOR_TOKEN: 'ui-audit-supervisor-token',
      HA_API_BASE_OVERRIDE: haUrl,
      HA_WS_URL_OVERRIDE: `${haUrl.replace(/^http/, 'ws')}/api/websocket`,
      FAMILY_NAME: 'Audit Family',
      THEME: 'skylight',
      NODE_PATH: path.join(root, 'node_modules'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs = { text: '' };
  const onData = (chunk) => { logs.text += chunk.toString('utf8'); };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);

  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Beacon did not listen\n${logs.text}`));
    }, 20_000);
    const check = () => {
      const match = /Beacon server listening on port (\d+)/.exec(logs.text);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    };
    child.stdout.on('data', check);
    child.stderr.on('data', check);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Beacon exited ${code}\n${logs.text}`));
    });
  });

  const codeMatch = await poll(() => /Beacon pairing code: (\d{6})/.exec(logs.text), 10_000);
  if (!codeMatch) throw new Error(`pairing code missing\n${logs.text}`);

  return {
    child,
    port,
    code: codeMatch[1],
    logs,
    runDir,
    baseUrl: `http://127.0.0.1:${port}`,
    stop: async () => {
      if (child.killed || child.exitCode != null) return;
      child.kill('SIGTERM');
      await Promise.race([
        new Promise((resolve) => child.once('exit', resolve)),
        new Promise((resolve) => setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 3000)),
      ]);
      try { rmSync(runDir, { recursive: true, force: true }); } catch { /* ignore */ }
    },
  };
}

function poll(fn, timeoutMs, intervalMs = 100) {
  const started = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      const value = fn();
      if (value) return resolve(value);
      if (Date.now() - started >= timeoutMs) return resolve(null);
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

function attachCollectors(page, label) {
  const state = {
    label,
    consoleErrors: [],
    pageErrors: [],
    failed5xx: [],
  };

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (IGNORED_CONSOLE.some((re) => re.test(text))) return;
    state.consoleErrors.push(text);
  });
  page.on('pageerror', (err) => {
    state.pageErrors.push(String(err?.message || err));
  });
  page.on('response', (res) => {
    const status = res.status();
    if (status < 500) return;
    const url = res.url();
    // Static sourcemaps / optional assets are not part of the product surface.
    if (/\.(map|woff2?)(\?|$)/i.test(url)) return;
    state.failed5xx.push({ status, url });
  });

  return state;
}

async function screenshot(page, name) {
  mkdirSync(path.join(OUT, 'screenshots'), { recursive: true });
  const file = path.join(OUT, 'screenshots', name);
  await page.screenshot({ path: file, fullPage: false, animations: 'disabled', caret: 'hide' });
  screenshots.push(name);
  return file;
}

async function pairDevice(page, baseUrl, code, label) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Pair this device' }).waitFor({ timeout: 20_000 });
  await page.getByLabel('Family PIN or pairing code').fill(code);
  await page.getByLabel('Name for this device').fill(label);
  await page.getByRole('button', { name: 'Pair this device' }).click();
  await page.getByRole('heading', { name: 'Pair this device' }).waitFor({ state: 'detached', timeout: 20_000 });
  // Production server injects __BEACON_CONFIG__, so onboarding is skipped.
  await page.waitForSelector('.beacon, .focus-view', { timeout: 30_000 });
}

async function ensureTheme(page, themeId, mode) {
  await page.evaluate((id) => {
    localStorage.setItem('beacon-theme', id);
    try {
      const raw = localStorage.getItem('beacon-settings');
      const parsed = raw ? JSON.parse(raw) : {};
      parsed.themeId = id;
      localStorage.setItem('beacon-settings', JSON.stringify(parsed));
    } catch {
      localStorage.setItem('beacon-settings', JSON.stringify({ themeId: id }));
    }
  }, themeId);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.beacon, .focus-view, .pair-device', { timeout: 30_000 });
  await page.waitForFunction((expected) => {
    return document.documentElement.getAttribute('data-theme') === expected;
  }, mode, { timeout: 10_000 }).catch(() => {
    fail('theme', `Expected data-theme=${mode} for ${themeId}`, {
      actual: null,
      themeId,
    });
  });
}

async function openNav(page, label) {
  const direct = page.getByRole('button', { name: label, exact: true });
  if (await direct.count()) {
    await direct.first().click();
    return;
  }
  const more = page.getByRole('button', { name: 'More', exact: true });
  if (await more.count()) {
    await more.first().click();
    const item = page.getByRole('button', { name: label, exact: true });
    await item.first().click();
    return;
  }
  // Sidebar links may be rendered as buttons with titles.
  const titled = page.locator(`[title="${label}"]`);
  if (await titled.count()) {
    await titled.first().click();
    return;
  }
  throw new Error(`Could not find navigation for ${label}`);
}

async function openSettingsSection(page, label) {
  await openNav(page, 'Settings');
  const nav = page.getByRole('button', { name: label, exact: true });
  await nav.first().waitFor({ timeout: 15_000 });
  await nav.first().click();
}

async function seedFamilyMember(baseUrl, cookieHeader) {
  const member = {
    id: 'audit-kid',
    name: 'Audit Kid',
    avatar: '🧒',
    color: '#3b82f6',
    role: 'child',
    kidDisplayStyle: 'younger',
  };
  const res = await fetch(`${baseUrl}/beacon-data/beacon_family_members`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookieHeader,
    },
    body: JSON.stringify([member]),
  });
  if (!res.ok) {
    throw new Error(`Failed to seed family member: ${res.status} ${await res.text()}`);
  }
  return member;
}

async function cookieHeader(context) {
  const cookies = await context.cookies();
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

async function checkOverflowAndClipping(page, scope, selectors, { checkOverlap = false } = {}) {
  const result = await page.evaluate(({ sels, checkOverlap: overlapCheck }) => {
    function painted(el) {
      if (!el || !(el instanceof Element)) return false;
      let node = el;
      while (node && node.nodeType === 1) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          return false;
        }
        node = node.parentElement;
      }
      const rect = el.getBoundingClientRect();
      return rect.width >= 1 && rect.height >= 1;
    }

    const issues = [];
    const docEl = document.documentElement;
    if (docEl.scrollWidth > docEl.clientWidth + 1) {
      issues.push({
        type: 'horizontal-overflow',
        scrollWidth: docEl.scrollWidth,
        clientWidth: docEl.clientWidth,
      });
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el || !(el instanceof HTMLElement) || !painted(el)) continue;
      const rect = el.getBoundingClientRect();
      const fullyOutside =
        rect.right < 0 ||
        rect.bottom < 0 ||
        rect.left > vw ||
        rect.top > vh;
      if (fullyOutside) {
        issues.push({
          type: 'clipped',
          selector: sel,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          viewport: { vw, vh },
        });
      }
    }

    if (overlapCheck) {
      const call = document.querySelector('.intercom-launch');
      const voice = document.querySelector('.voice-assist-controls');
      if (call && voice && painted(call) && painted(voice)) {
        const a = call.getBoundingClientRect();
        const b = voice.getBoundingClientRect();
        const overlap = !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
        if (overlap) {
          issues.push({ type: 'overlap', a: '.intercom-launch', b: '.voice-assist-controls' });
        }
      }
    }
    return issues;
  }, { sels: selectors, checkOverlap });

  for (const issue of result) {
    fail('layout', `${scope}: ${issue.type}`, { issue });
  }
}

async function checkContrast(page, scope, selectors) {
  const results = await page.evaluate((sels) => {
    function parseColor(input) {
      if (!input || input === 'transparent' || input === 'rgba(0, 0, 0, 0)') return null;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillStyle = input;
      const computed = ctx.fillStyle;
      const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/.exec(computed);
      if (!m) return null;
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: m[4] === undefined ? 1 : Number(m[4]),
      };
    }
    function srgbToLin(c) {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }
    function luminance({ r, g, b }) {
      return 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
    }
    function contrast(a, b) {
      const L1 = luminance(a);
      const L2 = luminance(b);
      const lighter = Math.max(L1, L2);
      const darker = Math.min(L1, L2);
      return (lighter + 0.05) / (darker + 0.05);
    }
    function solidBackground(el) {
      let node = el;
      while (node && node !== document.documentElement) {
        const style = getComputedStyle(node);
        const bg = parseColor(style.backgroundColor);
        if (bg && bg.a >= 0.95) return bg;
        node = node.parentElement;
      }
      return parseColor(getComputedStyle(document.documentElement).backgroundColor)
        || parseColor(getComputedStyle(document.body).backgroundColor);
    }

    const out = [];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const style = getComputedStyle(el);
      const fg = parseColor(style.color);
      const bg = solidBackground(el);
      if (!fg || !bg) continue;
      const ratio = contrast(fg, bg);
      out.push({
        selector: sel,
        ratio: Number(ratio.toFixed(2)),
        fg,
        bg,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
      });
    }
    return out;
  }, selectors);

  for (const row of results) {
    const sizePx = Number.parseFloat(row.fontSize) || 16;
    const weight = Number.parseInt(row.fontWeight, 10) || 400;
    const large = sizePx >= 24 || (sizePx >= 18.66 && weight >= 700);
    const min = large ? 3 : 4.5;
    if (row.ratio < min) {
      fail('contrast', `${scope}: low contrast on ${row.selector}`, {
        ratio: row.ratio,
        minimum: min,
        fg: row.fg,
        bg: row.bg,
      });
    }
  }
}

async function settle(page) {
  await page.evaluate(async () => {
    if (document.fonts) await document.fonts.ready;
  }).catch(() => {});
  await page.waitForTimeout(250);
}

async function auditPairing(page, baseUrl, code) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Pair this device' }).waitFor({ timeout: 20_000 });
  await screenshot(page, shotName('setup', 'pairing'));
  await checkOverflowAndClipping(page, 'pairing', ['.pair-device-card', '.pair-device-submit']);
  await checkContrast(page, 'pairing', ['.pair-device-title', '.pair-device-subtitle', '.pair-device-submit']);

  await page.getByLabel('Family PIN or pairing code').fill(code);
  await page.getByLabel('Name for this device').fill('Audit Tablet');
  await page.getByRole('button', { name: 'Pair this device' }).click();
  await page.getByRole('heading', { name: 'Pair this device' }).waitFor({ state: 'detached', timeout: 20_000 });
  await page.waitForSelector('.beacon', { timeout: 30_000 });
  await screenshot(page, shotName('setup', 'paired-dashboard'));
}

/**
 * Fresh installs show a first-run checklist modal that intercepts clicks.
 * Audit that surface once, then dismiss it through the visible Skip control
 * so the rest of the audit can reach the app chrome.
 *
 * Exported for unit tests; used by the nightly audit after pairing.
 */
export async function dismissSetupChecklist(page, options = {}) {
  const {
    overlaySelector = SETUP_CHECKLIST_OVERLAY,
    skipName = SETUP_CHECKLIST_SKIP_NAME,
    timeoutMs = 15_000,
    onShown,
  } = options;

  const overlay = page.locator(overlaySelector);
  try {
    await overlay.waitFor({ state: 'visible', timeout: timeoutMs });
  } catch (err) {
    throw new Error(`setup checklist overlay not shown: ${err.message || err}`);
  }

  if (typeof onShown === 'function') {
    await onShown(page);
  }

  const skip = page.getByRole('button', { name: skipName });
  await skip.waitFor({ state: 'visible', timeout: timeoutMs });
  await skip.click({ timeout: timeoutMs });
  await overlay.waitFor({ state: 'hidden', timeout: timeoutMs });
  return { dismissed: true };
}

async function auditAndDismissSetupChecklist(page) {
  const scope = 'setup-checklist';
  try {
    await dismissSetupChecklist(page, {
      onShown: async () => {
        await settle(page);
        await screenshot(page, shotName('setup', 'checklist'));
        await checkOverflowAndClipping(page, scope, [
          SETUP_CHECKLIST_OVERLAY,
          '.setup-checklist-card',
          '.setup-checklist-skip',
        ]);
        await checkContrast(page, scope, [
          '.setup-checklist-title',
          '.setup-checklist-subtitle',
          '.setup-checklist-skip',
        ]);
      },
    });
  } catch (err) {
    fail('setup-checklist', `${scope}: ${err.message || err}`);
    await screenshot(page, shotName('setup', 'checklist', 'error')).catch(() => {});
  }
}

async function waitForView(page, view) {
  const main = page.locator('.beacon-main');
  await main.waitFor({ state: 'attached', timeout: 15_000 });
  if (view.readyText) {
    await main.getByText(view.readyText).first().waitFor({ state: 'visible', timeout: 15_000 });
    return;
  }
  if (view.ready) {
    await page.locator(view.ready()).first().waitFor({ state: 'attached', timeout: 15_000 });
  }
}

async function auditMainViews(page, theme, viewport) {
  for (const view of MAIN_VIEWS) {
    const scope = `${viewport.id}/${theme.id}/${view.id}`;
    try {
      await openNav(page, view.label);
      await waitForView(page, view);
      await settle(page);
      await screenshot(page, shotName(viewport.id, theme.id, view.id));
      await checkOverflowAndClipping(page, scope, [
        '.intercom-launch',
        '.voice-assist-type',
        '.voice-assist-mic',
      ]);
      if (view.id === 'dashboard') {
        await checkContrast(page, scope, [
          '.dash-topbar-time',
          '.dash-topbar-date',
        ]);
      }
    } catch (err) {
      fail('navigation', `${scope}: ${err.message || err}`);
      await screenshot(page, shotName(viewport.id, theme.id, view.id, 'error')).catch(() => {});
    }
  }
}

async function auditSettings(page, theme, viewport) {
  for (const section of SETTINGS_SECTIONS) {
    const scope = `${viewport.id}/${theme.id}/settings-${section.id}`;
    try {
      await openSettingsSection(page, section.label);
      await page.getByText(section.ready, { exact: false }).first().waitFor({ timeout: 15_000 });
      await settle(page);
      await screenshot(page, shotName(viewport.id, theme.id, 'settings', section.id));
      await checkOverflowAndClipping(page, scope, [
        '.settings-nav-item--active',
      ]);
      await checkContrast(page, scope, ['.settings-section-title', '.settings-row-label']);
    } catch (err) {
      fail('settings', `${scope}: ${err.message || err}`);
      await screenshot(page, shotName(viewport.id, theme.id, 'settings', section.id, 'error')).catch(() => {});
    }
  }
}

async function auditKidDisplay(page, baseUrl, theme, viewport) {
  const scope = `${viewport.id}/${theme.id}/kid-display`;
  try {
    await page.goto(`${baseUrl}/?display=audit-kid`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.focus-view', { timeout: 30_000 });
    await page.getByText(/Good (morning|afternoon|evening)|Goodnight/i).first().waitFor({ timeout: 15_000 });
    await settle(page);

    // Open text-command card (assist) when the control is present.
    const typeBtn = page.getByRole('button', { name: 'Type a command' });
    if (await typeBtn.count()) {
      await typeBtn.first().click();
      await page.locator('.voice-assist-card').waitFor({ timeout: 10_000 });
    } else {
      fail('kid-display', `${scope}: Type a command control missing`);
    }

    const callBtn = page.getByRole('button', { name: 'Call' });
    if (await callBtn.count()) {
      const box = await callBtn.first().boundingBox();
      // Compact landscape on 8-inch Portal Mini uses a 48px Call control.
      // Flag only when the painted target drops below a usable 44px.
      if (!box || box.height < 44 || box.width < 44) {
        fail('kid-display', `${scope}: Call button smaller than 44px tap target`, { box });
      }
    } else {
      fail('kid-display', `${scope}: Call button missing (expected with a second paired screen)`);
    }

    await screenshot(page, shotName(viewport.id, theme.id, 'kid-display'));
    await checkOverflowAndClipping(page, scope, [
      '.voice-assist-card',
      '.voice-assist-type',
      '.voice-assist-mic',
      '.intercom-launch--kid',
    ], { checkOverlap: true });
    await checkContrast(page, scope, [
      '.focus-greeting',
      '.focus-name',
      '.voice-assist-kicker',
      '.voice-assist-card',
      '.intercom-launch--kid',
    ]);

    // Intercom idle UI: open picker if Call is available.
    if (await callBtn.count()) {
      await callBtn.first().click();
      await page.getByText(/Call a screen|No other paired screens/i).first().waitFor({ timeout: 10_000 });
      await screenshot(page, shotName(viewport.id, theme.id, 'intercom-picker'));
      const cancel = page.getByRole('button', { name: 'Cancel' });
      if (await cancel.count()) await cancel.first().click();
    }
  } catch (err) {
    fail('kid-display', `${scope}: ${err.message || err}`);
    await screenshot(page, shotName(viewport.id, theme.id, 'kid-display', 'error')).catch(() => {});
  } finally {
    // Leave focus mode for the next theme/viewport cycle.
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' }).catch(() => {});
  }
}

function recordCollector(state, scope) {
  for (const text of state.consoleErrors) {
    fail('console', `${scope}: ${text}`);
  }
  for (const text of state.pageErrors) {
    fail('pageerror', `${scope}: ${text}`);
  }
  for (const hit of state.failed5xx) {
    fail('http-5xx', `${scope}: ${hit.status} ${hit.url}`);
  }
  state.consoleErrors.length = 0;
  state.pageErrors.length = 0;
  state.failed5xx.length = 0;
}

async function runAudit({ baseUrl, pairingCode }) {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(path.join(OUT, 'screenshots'), { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    // Second paired screen so Intercom shows a Call button.
    const peer = await browser.newContext({
      viewport: { width: 1024, height: 600 },
      locale: 'en-US',
      reducedMotion: 'reduce',
    });
    const peerPage = await peer.newPage();
    attachCollectors(peerPage, 'peer');
    await pairDevice(peerPage, baseUrl, pairingCode, 'Peer Screen');
    // Keep peer alive for signaling presence.

    const primary = await browser.newContext({
      viewport: { width: VIEWPORTS[0].width, height: VIEWPORTS[0].height },
      locale: 'en-US',
      reducedMotion: 'reduce',
    });
    const page = await primary.newPage();
    const collectors = attachCollectors(page, 'primary');

    await auditPairing(page, baseUrl, pairingCode);
    // One dedicated checklist check, then dismiss so nav/settings clicks work.
    await auditAndDismissSetupChecklist(page);
    recordCollector(collectors, 'pairing');

    const header = await cookieHeader(primary);
    await seedFamilyMember(baseUrl, header);

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of THEMES) {
        const scope = `${viewport.id}/${theme.id}`;
        await ensureTheme(page, theme.id, theme.mode);
        await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.beacon', { timeout: 30_000 });
        await settle(page);
        await screenshot(page, shotName(viewport.id, theme.id, 'dashboard-home'));

        await auditMainViews(page, theme, viewport);
        await auditSettings(page, theme, viewport);
        await auditKidDisplay(page, baseUrl, theme, viewport);
        recordCollector(collectors, scope);
      }
    }

    await peer.close();
    await primary.close();
  } finally {
    await browser.close();
  }
}

function writeReport({ baseUrl, pairingCode, startedAt }) {
  const errors = findings.filter((f) => f.severity === 'error');
  const warnings = findings.filter((f) => f.severity === 'warning');
  const report = {
    ok: errors.length === 0,
    startedAt,
    finishedAt: new Date().toISOString(),
    baseUrl,
    pairingCodePresent: Boolean(pairingCode),
    viewports: VIEWPORTS,
    themes: THEMES.map((t) => t.id),
    screenshotCount: screenshots.length,
    screenshots,
    errorCount: errors.length,
    warningCount: warnings.length,
    findings,
  };
  writeFileSync(path.join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);

  const lines = [
    `# Beacon UI audit report`,
    ``,
    `- Result: ${report.ok ? 'PASS' : 'FAIL'}`,
    `- Errors: ${report.errorCount}`,
    `- Warnings: ${report.warningCount}`,
    `- Screenshots: ${report.screenshotCount}`,
    `- Base URL: ${baseUrl}`,
    ``,
  ];
  if (errors.length) {
    lines.push(`## Failures`);
    for (const f of errors) {
      lines.push(`- **${f.check}**: ${f.message}`);
    }
    lines.push(``);
  }
  if (warnings.length) {
    lines.push(`## Warnings`);
    for (const f of warnings) {
      lines.push(`- **${f.check}**: ${f.message}`);
    }
    lines.push(``);
  }
  writeFileSync(path.join(OUT, 'report.md'), `${lines.join('\n')}\n`);
  return report;
}

async function main() {
  const startedAt = new Date().toISOString();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  let ha;
  let beacon;
  let dataDir;
  try {
    let baseUrl = process.env.UI_AUDIT_BASE_URL || '';
    let pairingCode = process.env.UI_AUDIT_PAIRING_CODE || '';

    if (!baseUrl) {
      dataDir = mkdtempSync(path.join(tmpdir(), 'beacon-ui-audit-'));
      // Truly empty data directory (server creates files on demand).
      ha = await startDummyHa();
      beacon = await startBeacon({
        dataDir,
        haUrl: ha.url,
        portHint: process.env.UI_AUDIT_PORT || 0,
      });
      baseUrl = beacon.baseUrl;
      pairingCode = beacon.code;
      writeFileSync(path.join(OUT, 'server.log'), beacon.logs.text);
    }

    await runAudit({ baseUrl, pairingCode });
    const report = writeReport({ baseUrl, pairingCode, startedAt });
    console.log(report.ok ? 'UI audit passed' : 'UI audit failed');
    console.log(`Report: ${path.join(OUT, 'report.md')}`);
    process.exitCode = report.ok ? 0 : 1;
  } catch (err) {
    fail('runner', String(err?.stack || err));
    writeReport({ baseUrl: process.env.UI_AUDIT_BASE_URL || '', pairingCode: '', startedAt });
    console.error(err);
    process.exitCode = 1;
  } finally {
    await beacon?.stop?.();
    await ha?.close?.();
    if (dataDir && existsSync(dataDir)) {
      try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main();
}
