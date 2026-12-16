import { createServer, type Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ANDROID_SHELL_FLAG } from './android-shell';

/**
 * The HTML-injection path inserts a classic script immediately after `<head>`.
 * The app bundle is a deferred module (`index.html` puts it in the body; a
 * Vite build puts it in `<head>`). This loads both shapes in Chromium and
 * checks the flag is already set when the module runs. Document-start
 * injection on WebView 89+ runs even earlier than this.
 */
function pageHtml(moduleIn: 'head' | 'body' | 'after-module'): string {
  const flag = ANDROID_SHELL_FLAG;
  const classic = `<script>window.__order=(window.__order||[]);window.__order.push('bridge');window.${flag}=1;</script>`;
  const module = `<script type="module">window.__order.push('module');window.__moduleSawFlag=window.${flag}===1;</script>`;
  if (moduleIn === 'head') {
    return `<!doctype html><html><head>${classic}<meta charset="utf-8">${module}</head><body></body></html>`;
  }
  // HTML injection before </head> can leave the module tag earlier in the
  // document. Module scripts are deferred, so the classic script still runs
  // first.
  if (moduleIn === 'after-module') {
    return `<!doctype html><html><head>${module}${classic}</head><body></body></html>`;
  }
  return `<!doctype html><html><head>${classic}<meta charset="utf-8"></head><body>${module}</body></html>`;
}

describe('Android shell flag runs before the app module', () => {
  let server: Server;
  let browser: Browser;
  let port: number;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const which = req.url?.includes('after-module')
      ? 'after-module'
      : req.url?.includes('head')
        ? 'head'
        : 'body';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(pageHtml(which));
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    port = (server.address() as AddressInfo).port;
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it.each(['body', 'head', 'after-module'] as const)('sets the flag before a module script (%s)', async (where) => {
    const page = await browser.newPage();
    try {
      await page.goto(`http://127.0.0.1:${port}/${where}`, { waitUntil: 'load' });
      const seen = await page.evaluate(() => ({
        order: (window as unknown as { __order: string[] }).__order,
        saw: (window as unknown as { __moduleSawFlag: boolean }).__moduleSawFlag,
      }));
      expect(seen.order).toEqual(['bridge', 'module']);
      expect(seen.saw).toBe(true);
    } finally {
      await page.close();
    }
  });
});
