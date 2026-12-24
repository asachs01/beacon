import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import { mkdtemp, mkdir, readFile, writeFile, cp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const TOKEN = 'mealie-token-sentinel-do-not-leak';

interface Running {
  child: ChildProcess;
  port: number;
  logs: { text: string };
}

const children: ChildProcess[] = [];
const closers: Array<() => Promise<void>> = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM');
  }
  await Promise.all(closers.splice(0).map((close) => close()));
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function startMealie(): Promise<{ url: string; hits: Array<{ url: string; authorization: string | undefined }> }> {
  const hits: Array<{ url: string; authorization: string | undefined }> = [];
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url || '', authorization: req.headers.authorization });
    const url = req.url || '';
    if (url.startsWith('/api/users/self')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ groupSlug: 'home' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      items: [{
        entryType: 'dinner',
        date: '2026-12-03',
        title: 'Ignore this title',
        recipe: { name: 'Tacos', slug: 'tacos' },
      }],
      totalPages: 1,
    }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('mealie mock has no port');
  closers.push(() => new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  }));
  return { url: `http://127.0.0.1:${address.port}`, hits };
}

async function startBeacon(env: Record<string, string>): Promise<Running> {
  const dir = await mkdtemp(join(tmpdir(), 'beacon-mealie-http-'));
  dirs.push(dir);
  const dataDir = join(dir, 'data');
  const dist = join(dir, 'dist');
  await mkdir(dataDir, { recursive: true });
  await mkdir(join(dist, 'assets'), { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Beacon</title>');
  await writeFile(join(dataDir, 'beacon_family_members.json'), JSON.stringify([
    { id: 'ada', name: 'Ada', color: '#3b82f6', pin: '1234' },
  ]));
  await cp(join(root, 'server.cjs'), join(dir, 'server.cjs'));
  await cp(join(root, 'lib'), join(dir, 'lib'), { recursive: true });

  const child = spawn(process.execPath, ['server.cjs'], {
    cwd: dir,
    env: {
      ...process.env,
      BEACON_SECRETS_PATH: join(dir, 'missing-parent', 'secrets.yaml'),
      HA_URL: 'http://127.0.0.1:9',
      HA_TOKEN: 'ha-token-not-the-mealie-token',
      ...env,
      BEACON_DATA: dataDir,
      BEACON_DIST: dist,
      BEACON_PORT: '0',
      BEACON_DISABLE_JOBS: '1',
      NODE_PATH: join(root, 'node_modules'),
    },
  });
  children.push(child);
  const logs = { text: '' };
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not listen\n${logs.text}`)), 8000);
    const onData = (chunk: Buffer) => {
      logs.text += chunk.toString('utf8');
      const match = /Beacon server listening on port (\d+)/.exec(logs.text);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited ${code}\n${logs.text}`));
    });
  });
  return { child, port, logs };
}

async function pair(base: string): Promise<string> {
  const paired = await fetch(`${base}/beacon-auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: '1234', label: 'Kitchen' }),
  });
  expect(paired.status).toBe(200);
  const body = await paired.json() as { token: string };
  expect(body.token).not.toContain(TOKEN);
  return body.token;
}

describe('Mealie HTTP routes', () => {
  it('requires a session, keeps the token out of every response, and maps the plan', async () => {
    const mealie = await startMealie();
    const beacon = await startBeacon({
      MEALIE_URL: mealie.url,
      MEALIE_TOKEN: TOKEN,
    });
    const base = `http://127.0.0.1:${beacon.port}`;

    const locked = await fetch(`${base}/api/mealie/meal-plan?start=2026-12-01&end=2026-12-07`);
    expect(locked.status).toBe(401);
    expect(await locked.json()).toEqual({ error: 'pairing_required' });
    const lockedStatus = await fetch(`${base}/api/mealie/status`);
    expect(lockedStatus.status).toBe(401);
    expect(mealie.hits).toEqual([]);

    const pub = await fetch(`${base}/runtime-config.js`);
    const pubBody = await pub.text();
    expect(pub.status).toBe(200);
    expect(pubBody).not.toContain(TOKEN);
    expect(pubBody).not.toContain('mealie');

    const session = await pair(base);
    const auth = { Authorization: `Bearer ${session}` };

    const config = await fetch(`${base}/beacon-api/runtime-config`, { headers: auth });
    const configBody = await config.text();
    expect(config.status).toBe(200);
    expect(configBody).not.toContain(TOKEN);
    expect(configBody).not.toContain('mealie');

    const status = await fetch(`${base}/api/mealie/status`, { headers: auth });
    const statusBody = await status.text();
    expect(status.status).toBe(200);
    expect(JSON.parse(statusBody)).toEqual({ configured: true, ok: false, lastSyncAt: null });
    expect(statusBody).not.toContain(TOKEN);
    expect(mealie.hits).toEqual([]);

    const bad = await fetch(`${base}/api/mealie/meal-plan?start=2026-02-31&end=2026-03-02`, { headers: auth });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'invalid_date' });
    expect(mealie.hits).toEqual([]);

    const plan = await fetch(`${base}/api/mealie/meal-plan?start=2026-12-01&end=2026-12-07`, { headers: auth });
    const planBody = await plan.text();
    expect(plan.status).toBe(200);
    expect(JSON.parse(planBody)).toEqual({
      configured: true,
      entries: [{
        date: '2026-12-03',
        meal_type: 'Dinner',
        name: 'Tacos',
        mealie_url: `${mealie.url}/g/home/r/tacos`,
      }],
    });
    expect(planBody).not.toContain(TOKEN);
    expect(mealie.hits.some((hit) => hit.authorization === `Bearer ${TOKEN}`)).toBe(true);
    expect(mealie.hits.every((hit) => !hit.url.includes(TOKEN))).toBe(true);
    expect(beacon.logs.text).not.toContain(TOKEN);

    const synced = await fetch(`${base}/api/mealie/status`, { headers: auth });
    const syncedBody = await synced.json() as { configured: boolean; ok: boolean; lastSyncAt: string | null; error?: string };
    expect(syncedBody.configured).toBe(true);
    expect(syncedBody.ok).toBe(true);
    expect(syncedBody.lastSyncAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(syncedBody.error).toBeUndefined();
    expect(JSON.stringify(syncedBody)).not.toContain(TOKEN);
  });

  it('does not call Mealie when the server is not configured', async () => {
    const mealie = await startMealie();
    const beacon = await startBeacon({
      MEALIE_URL: '',
      MEALIE_TOKEN: '',
    });
    const base = `http://127.0.0.1:${beacon.port}`;
    const session = await pair(base);
    const auth = { Authorization: `Bearer ${session}` };
    const status = await fetch(`${base}/api/mealie/status`, { headers: auth });
    expect(await status.json()).toEqual({ configured: false, ok: false, lastSyncAt: null });
    const plan = await fetch(`${base}/api/mealie/meal-plan?start=2026-12-01&end=2026-12-07`, { headers: auth });
    expect(await plan.json()).toEqual({ configured: false, entries: [] });
    expect(mealie.hits).toEqual([]);
    expect(beacon.logs.text).not.toContain(TOKEN);
  });
});

describe('run.sh Mealie token', () => {
  async function appDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-mealie-run-'));
    dirs.push(dir);
    await mkdir(join(dir, 'dist'), { recursive: true });
    await mkdir(join(dir, 'lib'), { recursive: true });
    await writeFile(join(dir, 'dist', 'index.html'), '<html><head></head><body></body></html>');
    await cp(join(root, 'lib', 'runtime-config.cjs'), join(dir, 'lib', 'runtime-config.cjs'));
    await writeFile(join(dir, 'server.cjs'), 'process.exit(0);\n');
    return dir;
  }

  async function run(script: string, env: Record<string, string>, dir: string) {
    const child = spawn('bash', ['-u', script], {
      cwd: root,
      env: {
        ...process.env,
        SUPERVISOR_TOKEN: '',
        MCP_ENABLED: 'false',
        MCP_API_KEY: '',
        BEACON_APP_DIR: dir,
        PATH: process.env.PATH,
        ...env,
      },
    });
    children.push(child);
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk.toString(); });
    child.stderr.on('data', (chunk) => { output += chunk.toString(); });
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    return { code, output };
  }

  it('exports the token for the server and does not print it or write it into runtime-config.js', async () => {
    const dir = await appDir();
    const standalone = await run('run.sh', {
      MEALIE_URL: 'http://mealie.local',
      MEALIE_TOKEN: TOKEN,
    }, dir);
    expect(standalone.code).toBe(0);
    expect(standalone.output).toContain('Mealie meal plan sync is configured.');
    expect(standalone.output).not.toContain(TOKEN);
    expect(standalone.output).not.toContain('http://mealie.local');
    const script = await readFile(join(dir, 'dist', 'runtime-config.js'), 'utf8');
    expect(script).not.toContain(TOKEN);
    expect(script).not.toContain('mealie');
  });

  it('reads the add-on options without printing the token', async () => {
    const dir = await appDir();
    const addon = await run('scripts/mcp-run-addon.sh', {
      SUPERVISOR_TOKEN: 'supervisor-token-not-mealie',
      MOCK_MEALIE_URL: 'http://mealie.local',
      MOCK_MEALIE_TOKEN: TOKEN,
      BEACON_RUN_SH: join(root, 'run.sh'),
    }, dir);
    expect(addon.code).toBe(0);
    expect(addon.output).toContain('Mealie meal plan sync is configured.');
    expect(addon.output).not.toContain(TOKEN);
    expect(addon.output).not.toContain('http://mealie.local');
    const script = await readFile(join(dir, 'dist', 'runtime-config.js'), 'utf8');
    expect(script).not.toContain(TOKEN);
    expect(script).not.toContain('mealie');
  });
});
