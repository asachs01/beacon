import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const codeMode = require(join(root, 'lib/mcp-code-mode.cjs'));
const {
  handleMessage,
  createMcpHttpServer,
  MIN_MCP_API_KEY_LENGTH,
  TOOLS,
} = require(join(root, 'mcp-server.cjs'));

const VALID_KEY = 'a'.repeat(MIN_MCP_API_KEY_LENGTH);

type Rpc = {
  result?: {
    tools?: Array<{ name: string }>;
    content?: Array<{ type: string; text: string }>;
    isError?: boolean;
  };
  error?: { code: number; message: string };
};

function rpc(method: string, params?: Record<string, unknown>, mode?: 'classic' | 'code' | 'both'): Promise<Rpc> {
  return handleMessage(
    { jsonrpc: '2.0', id: 1, method, params },
    mode ? { mode } : undefined,
  );
}

async function callTool(name: string, args: Record<string, unknown>, mode: 'classic' | 'code' | 'both' = 'code') {
  const response = await rpc('tools/call', { name, arguments: args }, mode);
  expect(response.error).toBeUndefined();
  const text = response.result?.content?.[0]?.text || '';
  return {
    isError: Boolean(response.result?.isError),
    raw: text,
    json: (() => {
      try { return JSON.parse(text); } catch { return null; }
    })(),
  };
}

function request(
  port: number,
  headers: Record<string, string>,
  path = '/health',
  method = 'GET',
  body?: string,
) {
  return new Promise<{ status: number; json: unknown }>((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path, method, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json: unknown = raw;
          try { json = JSON.parse(raw); } catch { /* keep raw */ }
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
  if (!address || typeof address === 'string') throw new Error('no port');
  return address.port;
}

describe('MCP Code Mode catalog search', () => {
  it('lists methods for a domain', () => {
    const result = codeMode.searchCatalog({ domain: 'chores' });
    expect(result.error).toBeUndefined();
    expect(result.count).toBeGreaterThan(0);
    expect(result.methods.every((m: { domain: string }) => m.domain === 'chores')).toBe(true);
    expect(result.methods.some((m: { name: string }) => m.name === 'beacon.chores.list')).toBe(true);
    expect(result.methods[0]).toMatchObject({
      signature: expect.any(String),
      parameters: expect.any(Object),
      example: expect.any(String),
    });
  });

  it('filters by free-text query across names and descriptions', () => {
    const result = codeMode.searchCatalog({ query: 'meal plan' });
    expect(result.count).toBeGreaterThan(0);
    expect(result.methods.every((m: { domain: string }) => m.domain === 'meals')).toBe(true);
  });

  it('rejects an unknown domain', () => {
    const result = codeMode.searchCatalog({ domain: 'spaceships' });
    expect(result.error).toMatch(/Unknown domain/);
    expect(result.methods).toEqual([]);
  });

  it('exposes search via tools/call in code mode', async () => {
    const listed = await rpc('tools/list', undefined, 'code');
    expect(listed.result?.tools?.map((t) => t.name).sort()).toEqual(['execute', 'search']);

    const result = await callTool('search', { domain: 'family' });
    expect(result.isError).toBe(false);
    expect(result.json.count).toBe(1);
    expect(result.json.methods[0].name).toBe('beacon.family.listMembers');
  });
});

describe('MCP Code Mode execute sandbox', () => {
  let dataDir: string;
  const previousDataDir = process.env.DATA_DIR;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'beacon-mcp-code-'));
    process.env.DATA_DIR = dataDir;
    writeFileSync(join(dataDir, 'beacon_family_members.json'), JSON.stringify([
      { id: 'p1', name: 'Aaron', role: 'parent' },
      { id: 'c1', name: 'Lennon', role: 'child' },
    ]));
    writeFileSync(join(dataDir, 'beacon_chores.json'), JSON.stringify([
      { id: 'ch1', name: 'Make bed', assigned_to: ['c1'], frequency: 'daily', value_cents: 50, icon: '🛏️' },
    ]));
    writeFileSync(join(dataDir, 'beacon_completions.json'), JSON.stringify([]));
    writeFileSync(join(dataDir, 'beacon_payouts.json'), JSON.stringify([]));
    writeFileSync(join(dataDir, 'beacon-settings.json'), JSON.stringify({
      familyName: 'Test Family',
      choresResetTime: '00:00',
      guestPin: '1234',
    }));
  });

  afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true });
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
  });

  it('chains multi-step SDK calls and captures console.log', async () => {
    const handleTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'beacon_list_family_members') {
        return { members: [{ id: 'c1', name: 'Lennon', role: 'child', hasPin: false }] };
      }
      if (name === 'beacon_create_chore') {
        return { success: true, chore: { name: args.name, assigned_to: ['c1'] } };
      }
      throw new Error(`unexpected tool ${name}`);
    });

    const beacon = codeMode.createBeaconSdk({ handleTool, dataDir });
    const result = await codeMode.executeSandbox(`
      console.log("starting");
      const { members } = await beacon.family.listMembers();
      const created = await beacon.chores.create({
        name: "Feed fish",
        assigned_to: [members[0].name],
        value_cents: 25,
      });
      return { memberCount: members.length, created };
    `, beacon);

    expect(result.error).toBeUndefined();
    expect(result.logs).toContain('starting');
    expect(result.result).toMatchObject({
      memberCount: 1,
      created: { success: true, chore: { name: 'Feed fish' } },
    });
    expect(handleTool).toHaveBeenCalledTimes(2);
  });

  it('reads and updates settings with guestPin redacted', async () => {
    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => { throw new Error('unused'); },
      dataDir,
    });

    const got = await codeMode.executeSandbox(`return await beacon.settings.get();`, beacon);
    expect(got.error).toBeUndefined();
    expect(got.result.familyName).toBe('Test Family');
    expect(got.result.guestPin).toBeUndefined();
    expect(got.result.guestPinSet).toBe(true);

    const updated = await codeMode.executeSandbox(
      `return await beacon.settings.update({ familyName: "Updated", choresResetTime: "04:00" });`,
      beacon,
    );
    expect(updated.error).toBeUndefined();
    expect(updated.result.familyName).toBe('Updated');
    expect(updated.result.choresResetTime).toBe('04:00');
  });

  it('lists paired devices without session secrets', async () => {
    const store = require(join(root, 'lib/device-sessions.cjs')).createSessionStore({ dataDir });
    await store.load();
    await store.createSession('Kitchen tablet');

    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => { throw new Error('unused'); },
      dataDir,
    });
    const result = await codeMode.executeSandbox(`return await beacon.devices.list();`, beacon);
    expect(result.error).toBeUndefined();
    expect(result.result.devices).toHaveLength(1);
    expect(result.result.devices[0]).toMatchObject({ label: 'Kitchen tablet' });
    expect(result.result.devices[0].tokenHash).toBeUndefined();
    expect(result.result.devices[0].token).toBeUndefined();
  });

  it('returns a clear error for thrown exceptions', async () => {
    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => { throw new Error('HA API 500: boom'); },
      dataDir,
    });
    const result = await codeMode.executeSandbox(
      `await beacon.lists.getItems("missing"); return "nope";`,
      beacon,
    );
    expect(result.result).toBeNull();
    expect(result.error).toMatch(/HA API 500/);
  });

  it('times out runaway async code', async () => {
    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => ({}),
      dataDir,
    });
    const result = await codeMode.executeSandbox(
      `await new Promise(() => {}); return 1;`,
      beacon,
      { timeoutMs: 200 },
    );
    expect(result.result).toBeNull();
    expect(result.error).toMatch(/timed out/i);
  });

  it('terminates runaway sync loops within the timeout', async () => {
    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => ({}),
      dataDir,
    });
    const started = Date.now();
    const result = await codeMode.executeSandbox(
      `while (true) {}`,
      beacon,
      { timeoutMs: 500 },
    );
    expect(result.result).toBeNull();
    expect(result.error).toMatch(/timed out/i);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('terminates non-yielding async loops within the timeout', async () => {
    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => ({}),
      dataDir,
    });
    const started = Date.now();
    const result = await codeMode.executeSandbox(
      `
        await Promise.resolve();
        while (true) {
          await Promise.resolve();
        }
      `,
      beacon,
      { timeoutMs: 500 },
    );
    expect(result.result).toBeNull();
    expect(result.error).toMatch(/timed out/i);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('blocks process, require, fs, and fetch globals', async () => {
    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => ({}),
      dataDir,
    });

    for (const snippet of [
      `return typeof process;`,
      `return typeof require;`,
      `return typeof fs;`,
      `return typeof fetch;`,
      `return typeof Buffer;`,
    ]) {
      const result = await codeMode.executeSandbox(snippet, beacon);
      expect(result.error).toBeUndefined();
      expect(result.result).toBe('undefined');
    }

    const evalBlocked = await codeMode.executeSandbox(`return eval("1+1");`, beacon);
    expect(evalBlocked.error).toBeTruthy();
  });

  it('blocks host-realm Function escapes via Object.constructor', async () => {
    const previousSecret = process.env.HASS_TOKEN;
    process.env.HASS_TOKEN = 'super-secret-ha-token';
    process.env.MCP_API_KEY = process.env.MCP_API_KEY || VALID_KEY;

    try {
      const beacon = codeMode.createBeaconSdk({
        handleTool: async () => ({}),
        dataDir,
      });

      const escaped = await codeMode.executeSandbox(
        `
          try {
            const proc = Object.constructor('return process')();
            return {
              escaped: true,
              hasProcess: typeof proc === 'object' && proc != null,
              hassToken: proc && proc.env ? proc.env.HASS_TOKEN : null,
              mcpKey: proc && proc.env ? proc.env.MCP_API_KEY : null,
            };
          } catch (err) {
            return {
              escaped: false,
              error: String(err && err.message ? err.message : err),
              processType: typeof process,
            };
          }
        `,
        beacon,
      );

      expect(escaped.error).toBeUndefined();
      expect(escaped.result.escaped).toBe(false);
      expect(escaped.result.processType).toBe('undefined');
      expect(JSON.stringify(escaped.result)).not.toContain('super-secret-ha-token');
      expect(JSON.stringify(escaped.result)).not.toMatch(/HASS_TOKEN|MCP_API_KEY|SUPERVISOR_TOKEN/);
    } finally {
      if (previousSecret === undefined) delete process.env.HASS_TOKEN;
      else process.env.HASS_TOKEN = previousSecret;
    }
  });

  it('blocks AsyncFunction constructor escapes', async () => {
    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => ({}),
      dataDir,
    });

    const escaped = await codeMode.executeSandbox(
      `
        try {
          const AsyncFunction = (async () => {}).constructor;
          const proc = AsyncFunction('return process')();
          return { escaped: true, hasProcess: typeof proc !== 'undefined' };
        } catch (err) {
          return {
            escaped: false,
            error: String(err && err.message ? err.message : err),
            processType: typeof process,
          };
        }
      `,
      beacon,
    );

    expect(escaped.error).toBeUndefined();
    expect(escaped.result.escaped).toBe(false);
    expect(escaped.result.processType).toBe('undefined');
  });

  it('blocks escapes via beacon SDK method .constructor', async () => {
    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => ({ chores: [] }),
      dataDir,
    });

    const escaped = await codeMode.executeSandbox(
      `
        try {
          const ctor = beacon.chores.list.constructor;
          const proc = ctor('return process')();
          return {
            escaped: true,
            hasProcess: typeof proc === 'object' && proc != null,
            env: proc && proc.env ? Object.keys(proc.env) : [],
          };
        } catch (err) {
          return {
            escaped: false,
            error: String(err && err.message ? err.message : err),
            processType: typeof process,
          };
        }
      `,
      beacon,
    );

    expect(escaped.error).toBeUndefined();
    expect(escaped.result.escaped).toBe(false);
    expect(escaped.result.processType).toBe('undefined');
  });

  it('blocks escapes via this.constructor.constructor', async () => {
    const beacon = codeMode.createBeaconSdk({
      handleTool: async () => ({}),
      dataDir,
    });

    const escaped = await codeMode.executeSandbox(
      `
        try {
          const proc = this.constructor.constructor('return process')();
          return { escaped: true, hasProcess: typeof proc !== 'undefined' };
        } catch (err) {
          return {
            escaped: false,
            error: String(err && err.message ? err.message : err),
            processType: typeof process,
          };
        }
      `,
      beacon,
    );

    expect(escaped.error).toBeUndefined();
    expect(escaped.result.escaped).toBe(false);
    expect(escaped.result.processType).toBe('undefined');
  });

  it('refuses classic tools on a code-mode connection and vice versa', async () => {
    const classicOnCode = await callTool('beacon_list_chores', {}, 'code');
    expect(classicOnCode.isError).toBe(true);
    expect(classicOnCode.raw).toMatch(/Unknown tool/);

    const codeOnClassic = await callTool('search', { query: 'chores' }, 'classic');
    expect(codeOnClassic.isError).toBe(true);
    expect(codeOnClassic.raw).toMatch(/Unknown tool/);
  });

  it('advertises both tool sets when mode is both', async () => {
    const listed = await rpc('tools/list', undefined, 'both');
    const names = listed.result?.tools?.map((t) => t.name) || [];
    expect(names).toEqual(expect.arrayContaining(['search', 'execute', 'beacon_list_chores']));
    expect(names).toHaveLength(TOOLS.length + 2);
  });
});

describe('MCP Code Mode HTTP routing', () => {
  const servers: http.Server[] = [];
  const previousMode = process.env.MCP_MODE;

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
    if (previousMode === undefined) delete process.env.MCP_MODE;
    else process.env.MCP_MODE = previousMode;
  });

  it('serves Code Mode tools only on /mcp/code while /mcp stays classic by default', async () => {
    delete process.env.MCP_MODE;
    const server = createMcpHttpServer({ apiKey: VALID_KEY });
    if (!server) throw new Error('expected HTTP server');
    servers.push(server);
    const port = await listen(server);

    const auth = { Authorization: `Bearer ${VALID_KEY}`, 'Content-Type': 'application/json' };

    const classic = await request(
      port,
      auth,
      '/mcp',
      'POST',
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    );
    expect(classic.status).toBe(200);
    const classicTools = (classic.json as Rpc).result?.tools?.map((t) => t.name) || [];
    expect(classicTools).toContain('beacon_list_chores');
    expect(classicTools).not.toContain('search');

    const code = await request(
      port,
      auth,
      '/mcp/code',
      'POST',
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    );
    expect(code.status).toBe(200);
    const codeTools = (code.json as Rpc).result?.tools?.map((t) => t.name).sort();
    expect(codeTools).toEqual(['execute', 'search']);

    const search = await request(
      port,
      auth,
      '/mcp/code',
      'POST',
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'search', arguments: { domain: 'weather' } },
      }),
    );
    expect(search.status).toBe(200);
    const searchBody = (search.json as Rpc).result?.content?.[0]?.text || '';
    expect(JSON.parse(searchBody).methods[0].name).toBe('beacon.weather.get');

    const health = await request(port, { Authorization: `Bearer ${VALID_KEY}` }, '/health');
    expect(health.status).toBe(200);
    expect(health.json).toMatchObject({
      status: 'ok',
      endpoints: expect.arrayContaining(['/mcp', '/mcp/code']),
    });
  });

  it('puts Code Mode tools on /mcp when MCP_MODE=code, and still keeps /mcp/code', async () => {
    process.env.MCP_MODE = 'code';
    const server = createMcpHttpServer({ apiKey: VALID_KEY });
    if (!server) throw new Error('expected HTTP server');
    servers.push(server);
    const port = await listen(server);
    const auth = { Authorization: `Bearer ${VALID_KEY}`, 'Content-Type': 'application/json' };

    const listed = await request(
      port,
      auth,
      '/mcp',
      'POST',
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    );
    const names = (listed.json as Rpc).result?.tools?.map((t) => t.name).sort();
    expect(names).toEqual(['execute', 'search']);
  });
});

describe('resolveMcpMode', () => {
  it('honors --code-mode and MCP_MODE', () => {
    expect(codeMode.resolveMcpMode([], {})).toBe('classic');
    expect(codeMode.resolveMcpMode(['node', 'mcp-server.cjs', '--code-mode'], {})).toBe('code');
    expect(codeMode.resolveMcpMode([], { MCP_MODE: 'both' })).toBe('both');
    expect(codeMode.resolveMcpMode([], { MCP_MODE: 'CODE' })).toBe('code');
    expect(codeMode.resolveMcpMode([], { MCP_MODE: 'nope' })).toBe('classic');
  });
});
