/**
 * Capture deslop before/after evidence for PR walkthroughs.
 * Does not write into docs-site/. Default output is repo-local
 * `artifacts/deslop/` (gitignored); override with DESLOP_OUT.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.DESLOP_OUT || path.join(root, 'artifacts', 'deslop');
const PORT = Number(process.env.DESLOP_PORT || 4177);
const BASE = `http://127.0.0.1:${PORT}`;
const TAG = process.env.DESLOP_TAG || 'after';

const fixtures = readFileSync(path.join(root, 'src/demo/fixtures.ts'), 'utf8');
const instant = fixtures.match(/export const DEMO_INSTANT = '([^']+)'/)?.[1];
if (!instant) throw new Error('DEMO_INSTANT missing');

const VIEWPORTS = [
  { name: 'portal_mini', width: 800, height: 531 },
  { name: 'tablet', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
];

const SHOTS = [
  { view: 'dashboard', ready: 'Team standup', file: 'dashboard' },
  { view: 'calendar', ready: 'Soccer practice', file: 'calendar' },
  { view: 'chores', ready: 'Feed the dog', file: 'chores' },
  { view: 'meals', ready: 'Meal plan', file: 'meals' },
  { view: 'grocery', ready: 'Milk', file: 'grocery' },
];

function startPreview() {
  const viteBin = path.join(root, 'node_modules/vite/bin/vite.js');
  return spawn(process.execPath, [
    viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort',
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
}

async function waitForServer(child) {
  let log = '';
  child.stdout.on('data', (c) => { log += c; });
  child.stderr.on('data', (c) => { log += c; });
  for (let i = 0; i < 60; i += 1) {
    if (child.exitCode != null) throw new Error(`preview exited\n${log}`);
    try {
      if ((await fetch(BASE)).ok) return;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`preview did not start\n${log}`);
}

async function main() {
  if (!existsSync(path.join(root, 'dist', 'index.html'))) {
    throw new Error('dist/ missing — run: npx vite build --mode demo');
  }
  mkdirSync(OUT, { recursive: true });
  const preview = startPreview();
  let browser;
  try {
    await waitForServer(preview);
    browser = await chromium.launch();
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 1,
      });
      await context.addInitScript(() => {
        const style = document.createElement('style');
        style.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; }';
        (document.head || document.documentElement).appendChild(style);
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(instant);
      for (const shot of SHOTS) {
        const url = `${BASE}/?view=${shot.view}`;
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await page.evaluate(async () => { if (document.fonts) await document.fonts.ready; });
        await page.getByText(shot.ready, { exact: false }).first().waitFor({ state: 'visible', timeout: 20000 });
        await page.waitForTimeout(150);
        const name = `deslop_parent_${shot.file}_${vp.name}_${TAG}.png`;
        const dest = path.join(OUT, name);
        await page.screenshot({ path: dest, animations: 'disabled', caret: 'hide' });
        console.log(`captured ${name}`);
      }
      await context.close();
    }
  } finally {
    if (browser) await browser.close();
    preview.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
