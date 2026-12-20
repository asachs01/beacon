/**
 * Capture Kid Display + dashboard at Portal Mini viewports for issue #329 review.
 * Usage: node scripts/capture-8inch-layout.mjs <out-dir>
 * Expects a demo build served on :4173 (vite preview).
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(root, 'tmp/8inch-shots'));
const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;

const fixtures = readFileSync(path.join(root, 'src/demo/fixtures.ts'), 'utf8');
const instant = fixtures.match(/export const DEMO_INSTANT = '([^']+)'/)?.[1];
const timeZone = fixtures.match(/export const DEMO_TIME_ZONE = '([^']+)'/)?.[1];
if (!instant || !timeZone) throw new Error('DEMO_INSTANT / DEMO_TIME_ZONE missing');

const VIEWPORTS = [
  { name: '1024x600', width: 1024, height: 600 },
  { name: '800x531', width: 800, height: 531 },
];

function startPreview() {
  const viteBin = path.join(root, 'node_modules/vite/bin/vite.js');
  return spawn(process.execPath, [
    viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort',
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
}

async function waitForServer(child) {
  let log = '';
  child.stdout.on('data', (chunk) => { log += chunk; });
  child.stderr.on('data', (chunk) => { log += chunk; });
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode != null) throw new Error(`vite preview exited early\n${log}`);
    try {
      const response = await fetch(BASE);
      if (response.ok) return;
    } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`vite preview did not start\n${log}`);
}

async function stabilize(context) {
  await context.addInitScript(() => {
    let seed = 1;
    Math.random = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const style = document.createElement('style');
    style.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; }';
    (document.head || document.documentElement).appendChild(style);
  });
}

async function open(page, urlPath, readyText) {
  await page.goto(`${BASE}/${urlPath.replace(/^\//, '')}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    if (document.fonts) await document.fonts.ready;
  });
  const target = page.getByText(readyText, { exact: false }).first();
  await target.waitFor({ state: 'attached', timeout: 15000 });
  if (!(await target.isVisible())) await target.scrollIntoViewIfNeeded();
  await target.waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(250);
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
  console.log(`captured ${name}`);
}

async function captureAt(browser, viewport, theme) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    locale: 'en-US',
    timezoneId: timeZone,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  await stabilize(context);
  const page = await context.newPage();
  await page.clock.setFixedTime(instant);

  const themeQ = theme === 'dark' ? 'midnight' : 'skylight';
  const suffix = `${viewport.name}-${theme}`;

  await open(page, `/?theme=${themeQ}&view=dashboard`, 'Team standup');
  await shot(page, `dashboard-${suffix}.png`);

  await open(page, `/?theme=${themeQ}&display=sam-rivera`, 'Get dressed');
  await shot(page, `kid-${suffix}.png`);

  await context.close();
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const preview = startPreview();
  let browser;
  try {
    await waitForServer(preview);
    browser = await chromium.launch();
    for (const viewport of VIEWPORTS) {
      for (const theme of ['light', 'dark']) {
        await captureAt(browser, viewport, theme);
      }
    }
  } finally {
    await browser?.close();
    preview.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
