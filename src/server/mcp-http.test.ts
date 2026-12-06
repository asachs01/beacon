import { spawn } from 'node:child_process';
import http from 'node:http';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const {
  createMcpHttpServer,
  apiKeyMatches,
  MIN_MCP_API_KEY_LENGTH,
  MCP_CONFIG_EXIT,
} = require(join(root, 'mcp-server.cjs'));

const VALID_KEY = 'a'.repeat(MIN_MCP_API_KEY_LENGTH);

function request(port: number, headers: Record<string, string>, path = '/health', method = 'GET', body?: string) {
  return new Promise<{ status: number; json: unknown }>((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json: unknown = raw;
          try { json = JSON.parse(raw); } catch { /* health and errors are JSON; keep raw if not */ }
          resolve({ status: res.statusCode || 0, json });
        });
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function listen(server: http.Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('MCP test server has no port');
  return address.port;
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', () => resolve()));
  const address = probe.address();
  if (!address || typeof address === 'string') throw new Error('no free port');
  await new Promise<void>((resolve, reject) => probe.close((err) => (err ? reject(err) : resolve())));
  return address.port;
}

describe('MCP HTTP auth', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  });

  it('compares the API key in constant time', () => {
    const spy = vi.spyOn(crypto, 'timingSafeEqual');
    expect(apiKeyMatches(VALID_KEY, VALID_KEY)).toBe(true);
    expect(apiKeyMatches(`${VALID_KEY}nope`, VALID_KEY)).toBe(false);
    expect(apiKeyMatches('short', VALID_KEY)).toBe(false);
    expect(apiKeyMatches('', VALID_KEY)).toBe(false);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('refuses to create a server when the key is missing or shorter than 32 characters', () => {
    expect(createMcpHttpServer({ apiKey: '' })).toBeNull();
    expect(createMcpHttpServer({ apiKey: 'short' })).toBeNull();
    expect(createMcpHttpServer({ apiKey: 'b'.repeat(MIN_MCP_API_KEY_LENGTH - 1) })).toBeNull();
    const previous = process.env.MCP_API_KEY;
    delete process.env.MCP_API_KEY;
    try {
      expect(createMcpHttpServer()).toBeNull();
    } finally {
      if (previous === undefined) delete process.env.MCP_API_KEY;
      else process.env.MCP_API_KEY = previous;
    }
  });

  it('exits without listening when HTTP mode has no usable key', async () => {
    const port = await freePort();
    const cases: Array<{ env: Record<string, string>; args?: string[] }> = [
      { env: { MCP_TRANSPORT: 'http', MCP_PORT: String(port) } },
      { env: { MCP_TRANSPORT: 'http', MCP_PORT: String(port), MCP_API_KEY: 'c'.repeat(31) } },
      { env: { MCP_PORT: String(port), MCP_API_KEY: '' }, args: ['--http'] },
    ];
    for (const testCase of cases) {
      const childEnv = { ...process.env, ...testCase.env };
      if (!Object.prototype.hasOwnProperty.call(testCase.env, 'MCP_API_KEY')) delete childEnv.MCP_API_KEY;
      const child = spawn(process.execPath, [join(root, 'mcp-server.cjs'), ...(testCase.args ?? [])], {
        env: childEnv,
      });
      let stderr = '';
      child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
      expect(code).toBe(MCP_CONFIG_EXIT);
      expect(stderr).toContain('Refusing to listen');
      await expect(request(port, {})).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    }
  });

  it('returns 401 for a missing or wrong key and accepts the configured key', async () => {
    const server = createMcpHttpServer({ apiKey: VALID_KEY });
    if (!server) throw new Error('expected the HTTP server to be created');
    servers.push(server);
    const port = await listen(server);

    const missing = await request(port, {});
    expect(missing.status).toBe(401);

    const wrong = await request(port, { Authorization: `Bearer ${'d'.repeat(32)}` });
    expect(wrong.status).toBe(401);

    const wrongHeader = await request(port, { 'X-API-Key': 'not-the-key' });
    expect(wrongHeader.status).toBe(401);

    const health = await request(port, { Authorization: `Bearer ${VALID_KEY}` });
    expect(health.status).toBe(200);
    expect(health.json).toMatchObject({ status: 'ok' });

    const headerKey = await request(port, { 'X-API-Key': VALID_KEY }, '/health');
    expect(headerKey.status).toBe(200);

    const rpc = await request(
      port,
      { Authorization: `Bearer ${VALID_KEY}`, 'Content-Type': 'application/json' },
      '/mcp',
      'POST',
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    );
    expect(rpc.status).toBe(200);
    expect(rpc.json).toMatchObject({ id: 1, result: {} });

    const preflight = await request(port, {}, '/mcp', 'OPTIONS');
    expect(preflight.status).toBe(401);
  });
});
