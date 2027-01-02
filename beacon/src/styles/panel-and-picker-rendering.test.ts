import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';

/**
 * Rendered checks for two bugs that only show in a real layout: a closed slide
 * panel painting its shadow inside the right edge (#366), and time and file
 * inputs keeping the browser's white native style in a dark theme (#370).
 */

const css = ['tokens.css', 'beacon.css', 'family.css', 'dark-theme.css']
  .map((name) => readFileSync(path.join(__dirname, name), 'utf-8'))
  .join('\n');

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
}, 30_000);

afterAll(async () => {
  await browser?.close();
});

async function withPage<T>(
  viewport: { width: number; height: number },
  body: string,
  run: (page: Page) => Promise<T>,
): Promise<T> {
  const page = await browser.newPage({ viewport });
  try {
    await page.setContent(`<!doctype html><html data-theme="dark"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <style>${css}</style></head><body>${body}</body></html>`);
    return await run(page);
  } finally {
    await page.close();
  }
}

const panel = (sidebar: string) => `<div class="beacon beacon--sidebar-${sidebar}">
  <div class="slide-panel slide-panel--right">
    <div class="slide-panel-header"><button type="button">Close</button></div>
  </div></div>`;

describe('closed slide panel', () => {
  it.each([
    { width: 1280, height: 800, sidebar: 'left' },
    { width: 1280, height: 800, sidebar: 'right' },
    { width: 1024, height: 600, sidebar: 'left' },
    { width: 800, height: 531, sidebar: 'left' },
    { width: 480, height: 800, sidebar: 'left' },
  ])('paints nothing at $width x $height, sidebar $sidebar', async ({ width, height, sidebar }) => {
    await withPage({ width, height }, panel(sidebar), async (page) => {
      const closed = await page.screenshot();
      await page.locator('.slide-panel').evaluate((el) => { el.style.display = 'none'; });
      const removed = await page.screenshot();
      expect(closed.equals(removed), 'closed panel changed pixels in the viewport').toBe(true);
    });
  }, 30_000);

  it('hides after closing and shows with its shadow when open', async () => {
    await withPage({ width: 1280, height: 800 }, panel('left'), async (page) => {
      const el = page.locator('.slide-panel');
      const style = () => el.evaluate(async (node) => {
        await Promise.all(node.getAnimations().map((animation) => animation.finished));
        const computed = getComputedStyle(node);
        return { visibility: computed.visibility, shadow: computed.boxShadow, right: node.getBoundingClientRect().right };
      });
      expect((await style()).visibility).toBe('hidden');

      await el.evaluate((node) => node.classList.add('slide-panel--open'));
      const open = await style();
      expect(open).toMatchObject({ visibility: 'visible', right: 1280 });
      expect(open.shadow).not.toBe('none');

      await el.evaluate((node) => node.classList.remove('slide-panel--open'));
      expect((await style()).visibility).toBe('hidden');
    });
  }, 30_000);
});

describe('time and file inputs', () => {
  it('match the text field in a dark theme', async () => {
    const body = `<div class="modal"><input type="text" class="form-input" />
      <input type="time" class="form-input" /><input type="file" class="form-input" /></div>`;
    await withPage({ width: 1280, height: 800 }, body, async (page) => {
      const [text, time, file] = await page.locator('.form-input').evaluateAll((inputs) => inputs.map((input) => {
        const s = getComputedStyle(input);
        return { background: s.backgroundColor, border: s.border, radius: s.borderRadius, scheme: s.colorScheme };
      }));
      expect(text.background).not.toBe('rgb(255, 255, 255)');
      expect(text.scheme).toBe('dark');
      expect(time).toEqual(text);
      expect(file).toEqual(text);

      const button = await page.locator('input[type="file"]').evaluate((input) => {
        const s = getComputedStyle(input, '::file-selector-button');
        return { border: s.borderStyle, radius: s.borderRadius };
      });
      expect(button).toEqual({ border: 'solid', radius: text.radius });
    });
  }, 30_000);
});
