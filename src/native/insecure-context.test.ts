import { createServer, type Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Chromium (the engine inside Android System WebView) treats http loopback as
 * a secure context and a LAN http origin as not. In an insecure context
 * `navigator.mediaDevices` is missing, so Calls and Pop In cannot open a
 * camera or microphone. The shell therefore keeps an http pairing on the
 * built-in https://localhost page.
 */
describe('LAN http is not a secure context', () => {
  let server: Server;
  let browser: Browser;
  let port: number;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>beacon</title>');
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    port = (server.address() as AddressInfo).port;
    browser = await chromium.launch({
      headless: true,
      args: ['--host-resolver-rules=MAP lan-beacon.test 127.0.0.1, MAP 192.0.2.10 127.0.0.1'],
    });
  });

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  async function probe(url: string) {
    const page = await browser.newPage();
    try {
      await page.goto(url, { waitUntil: 'load' });
      return await page.evaluate(() => ({
        isSecureContext: window.isSecureContext,
        mediaDevices: typeof navigator.mediaDevices,
        getUserMedia: typeof navigator.mediaDevices?.getUserMedia,
      }));
    } finally {
      await page.close();
    }
  }

  it('exposes mediaDevices on http loopback', async () => {
    const seen = await probe(`http://127.0.0.1:${port}/`);
    expect(seen.isSecureContext).toBe(true);
    expect(seen.mediaDevices).toBe('object');
    expect(seen.getUserMedia).toBe('function');
  });

  it('hides mediaDevices on a LAN hostname and a LAN IP', async () => {
    const byName = await probe(`http://lan-beacon.test:${port}/`);
    const byIp = await probe(`http://192.0.2.10:${port}/`);
    for (const seen of [byName, byIp]) {
      expect(seen.isSecureContext).toBe(false);
      expect(seen.mediaDevices).toBe('undefined');
      expect(seen.getUserMedia).toBe('undefined');
    }
  });
});
