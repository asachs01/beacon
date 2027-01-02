import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveBuiltInList } from '../../lib/voice-without-ha.cjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RAW_ERROR = /HA_URL|HA API|HA_TOKEN|ECONNREFUSED|token available|Action failed/;

interface Beacon {
  call: (method: string, requestPath: string, body?: unknown) => Promise<{ status: number; json: any }>;
  say: (text: string) => Promise<any>;
}

const children: ChildProcess[] = [];
const dirs: string[] = [];

async function freePort(): Promise<number> {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as net.AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function startBeacon(env: Record<string, string>): Promise<Beacon> {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'beacon-no-ha-data-'));
  const runDir = await mkdtemp(path.join(tmpdir(), 'beacon-no-ha-'));
  dirs.push(dataDir, runDir);
  // server.cjs runs next to no package.json in the image, so .js stays CommonJS.
  await cp(path.join(root, 'server.cjs'), path.join(runDir, 'server.cjs'));
  await cp(path.join(root, 'lib'), path.join(runDir, 'lib'), { recursive: true });
  const port = await freePort();
  const child = spawn(process.execPath, ['server.cjs'], {
    cwd: runDir,
    env: {
      ...process.env,
      NODE_PATH: path.join(root, 'node_modules'),
      SUPERVISOR_TOKEN: '',
      HA_URL: '',
      HA_TOKEN: '',
      HA_API_BASE_OVERRIDE: '',
      HA_WS_URL_OVERRIDE: '',
      BEACON_DATA: dataDir,
      BEACON_PORT: String(port),
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  let log = '';
  child.stdout?.on('data', (chunk) => { log += chunk; });
  child.stderr?.on('data', (chunk) => { log += chunk; });
  const deadline = Date.now() + 8000;
  while (!/Beacon pairing code: \d{6}/.test(log) || !log.includes('Beacon server listening')) {
    if (child.exitCode != null || Date.now() > deadline) throw new Error(`Beacon did not start:\n${log}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  let token = '';
  const call: Beacon['call'] = async (method, requestPath, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${requestPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  const secret = /Beacon pairing code: (\d{6})/.exec(log)?.[1];
  const paired = await call('POST', '/beacon-auth/pair', { secret, label: 'no HA test' });
  token = paired.json.token;
  return {
    call,
    say: async (text) => (await call('POST', '/beacon-action/voice', { text })).json,
  };
}

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode == null) {
      child.kill('SIGKILL');
      await once(child, 'exit');
    }
  }
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('standalone server without Home Assistant', () => {
  it('adds voice items to the built-in lists and keeps the ones already there', async () => {
    const beacon = await startBeacon({});
    const existing = {
      id: 'local-1', summary: 'Bread', status: 'needs_action', listId: 'beacon-shopping', createdAt: '2027-01-01T00:00:00.000Z',
    };
    await beacon.call('PUT', '/beacon-data/beacon-local-tasks', [existing]);

    expect(await beacon.say('add milk to the shopping list')).toEqual({
      response: 'Added milk to the Shopping List.',
      action: 'add_item',
      list_id: 'beacon-shopping',
      success: true,
    });
    await Promise.all([
      beacon.say('add eggs to the grocery list'),
      beacon.say('put call the plumber on my to-do list'),
    ]);

    const { json: tasks } = await beacon.call('GET', '/beacon-data/beacon-local-tasks');
    expect(tasks[0]).toEqual(existing);
    expect(tasks.map((task: any) => [task.summary, task.listId, task.status])).toEqual(expect.arrayContaining([
      ['Bread', 'beacon-shopping', 'needs_action'],
      ['milk', 'beacon-shopping', 'needs_action'],
      ['eggs', 'beacon-shopping', 'needs_action'],
      ['call the plumber', 'beacon-todo', 'needs_action'],
    ]));
    expect(tasks).toHaveLength(4);
    expect(new Set(tasks.map((task: any) => task.id)).size).toBe(4);
  }, 20000);

  it('answers every Home Assistant command in plain words', async () => {
    const beacon = await startBeacon({});
    const replies = {
      'add nails to the hardware list': /couldn't find a list called hardware/,
      'check off milk': /Connect Home Assistant/,
      'uncheck milk': /Connect Home Assistant/,
      "what's the weather": /Connect Home Assistant to hear the weather/,
      "what's on the calendar today": /Connect Home Assistant to hear today's calendar/,
      'pause music': /Connect Home Assistant to control music/,
      'set volume to 40': /Connect Home Assistant to control music/,
      'sing me a song': /didn't understand.*shopping list/,
    };
    for (const [text, expected] of Object.entries(replies)) {
      const body = await beacon.say(text);
      expect(body.response, text).toMatch(expected);
      expect(body.success, text).toBe(false);
      expect(JSON.stringify(body), text).not.toMatch(RAW_ERROR);
    }
    const { json: tasks } = await beacon.call('GET', '/beacon-data/beacon-local-tasks');
    expect(tasks).toBeNull();
  }, 20000);

  it('tells the browser Home Assistant is missing without naming server settings', async () => {
    const beacon = await startBeacon({});
    const config = await beacon.call('GET', '/beacon-api/runtime-config');
    expect(config.json.ha_configured).toBe(false);

    const states = await beacon.call('GET', '/api/states');
    expect(states.status).toBe(503);
    expect(states.json.code).toBe('ha_not_configured');

    const others = await Promise.all([
      beacon.call('POST', '/beacon-action/service', { domain: 'todo', service: 'get_items', data: { entity_id: 'todo.x' } }),
      beacon.call('POST', '/beacon-action/calendar-event', { op: 'delete', entity_id: 'calendar.x', uid: '1' }),
      beacon.call('POST', '/beacon-action/media-browse', {}),
      beacon.call('POST', '/beacon-action/media-photos', { media_content_id: '' }),
      beacon.call('POST', '/beacon-action/media-upload', {}),
    ]);
    for (const { json } of [states, ...others]) {
      expect(json.error).toBe('Home Assistant is not connected to Beacon yet.');
    }
  }, 20000);

  it('leaves Home Assistant commands on Home Assistant when it is configured but down', async () => {
    const beacon = await startBeacon({ HA_URL: `http://127.0.0.1:${await freePort()}`, HA_TOKEN: 'test-token' });
    const body = await beacon.say('add milk to the shopping list');
    expect(body).toEqual({
      response: "Couldn't reach Home Assistant. Please try again.",
      action: 'add_item',
      success: false,
    });
    expect((await beacon.call('GET', '/beacon-data/beacon-local-tasks')).json).toBeNull();
    expect((await beacon.call('GET', '/beacon-api/runtime-config')).json).not.toHaveProperty('ha_configured');
  }, 20000);

  it('tells 4xx refusals apart from reachability failures when Home Assistant is configured', async () => {
    const hits: string[] = [];
    let mode: 'refuse' | 'crash' = 'refuse';
    const ha = http.createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      if (mode === 'crash' || (req.method === 'POST' && String(req.url || '').includes('/api/services/'))) {
        const status = mode === 'crash' ? 503 : 404;
        const body = status === 503
          ? '{"message":"Internal error"}'
          : '{"message":"Entity not found."}';
        res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' });
        res.end(body);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end('[]');
    });
    ha.listen(0, '127.0.0.1');
    await once(ha, 'listening');
    const { port } = ha.address() as net.AddressInfo;
    try {
      const beacon = await startBeacon({
        HA_URL: `http://127.0.0.1:${port}`,
        HA_TOKEN: 'test-token',
      });

      const refused = await beacon.say('add milk to the shopping list');
      expect(refused).toEqual({
        response: "Home Assistant couldn't do that.",
        action: 'add_item',
        entity_id: null,
        success: false,
      });
      expect(hits.some((line) => line.startsWith('POST /api/services/todo/'))).toBe(true);

      mode = 'crash';
      const serverError = await beacon.say('add bread to the shopping list');
      expect(serverError).toEqual({
        response: "Couldn't reach Home Assistant. Please try again.",
        action: 'add_item',
        entity_id: null,
        success: false,
      });

      // Tear down HA so the next call is a network failure, not a status code.
      await new Promise<void>((resolve) => ha.close(() => resolve()));
      const down = await beacon.say('add eggs to the shopping list');
      expect(down).toEqual({
        response: "Couldn't reach Home Assistant. Please try again.",
        action: 'add_item',
        success: false,
      });
    } finally {
      if (ha.listening) await new Promise<void>((resolve) => ha.close(() => resolve()));
    }
  }, 20000);
});

describe('resolveBuiltInList', () => {
  it('matches the names people use and nothing else', () => {
    for (const hint of ['shopping', 'my shopping', 'grocery', 'Groceries']) {
      expect(resolveBuiltInList(hint)?.id, hint).toBe('beacon-shopping');
    }
    for (const hint of ['to-do', 'to do', 'todo', 'my tasks']) {
      expect(resolveBuiltInList(hint)?.id, hint).toBe('beacon-todo');
    }
    for (const hint of ['calendar', 'Costco', 'photodome', '', null]) {
      expect(resolveBuiltInList(hint), String(hint)).toBeNull();
    }
  });
});
