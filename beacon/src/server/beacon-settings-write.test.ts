import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const PAD_KITCHEN = `kitchen-${'k'.repeat(350_000)}`;
const PAD_DEN = `den-${'d'.repeat(350_000)}`;

interface Running {
  child: ChildProcess;
  port: number;
  code: string;
  dataDir: string;
  dir: string;
}

async function startBeacon(): Promise<Running> {
  const dir = await mkdtemp(join(tmpdir(), 'beacon-settings-write-'));
  const dataDir = join(dir, 'data');
  const dist = join(dir, 'dist');
  await mkdir(dataDir, { recursive: true });
  await mkdir(join(dist, 'assets'), { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Beacon</title>');
  await cp(join(root, 'server.cjs'), join(dir, 'server.cjs'));
  await cp(join(root, 'lib'), join(dir, 'lib'), { recursive: true });

  const child = spawn(process.execPath, ['server.cjs'], {
    cwd: dir,
    env: {
      ...process.env,
      SUPERVISOR_TOKEN: '',
      HA_URL: '',
      HA_TOKEN: '',
      HA_API_BASE_OVERRIDE: '',
      HA_WS_URL_OVERRIDE: '',
      BEACON_SECRETS_PATH: join(dir, 'missing-parent', 'secrets.yaml'),
      BEACON_DATA: dataDir,
      BEACON_DIST: dist,
      BEACON_PORT: '0',
      BEACON_DISABLE_JOBS: '1',
      NODE_PATH: join(root, 'node_modules'),
    },
  });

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

  const codeMatch = /Beacon pairing code: (\d{6})/.exec(logs.text);
  if (!codeMatch) throw new Error(`pairing code missing\n${logs.text}`);
  return { child, port, code: codeMatch[1], dataDir, dir };
}

async function stop(child: ChildProcess) {
  if (child.killed || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 2000);
    child.on('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function settingsBody(player: string, pad: string): string {
  return JSON.stringify({ musicDefaultPlayer: player, pad });
}

function assertCompleteSettings(raw: string): void {
  const parsed = JSON.parse(raw) as { musicDefaultPlayer?: string; pad?: string };
  const kitchen = parsed.musicDefaultPlayer === 'media_player.kitchen' && parsed.pad === PAD_KITCHEN;
  const den = parsed.musicDefaultPlayer === 'media_player.den' && parsed.pad === PAD_DEN;
  if (!kitchen && !den) {
    throw new Error(`torn settings (${raw.length} bytes)`);
  }
}

describe('beacon settings file writes', { timeout: 30_000 }, () => {
  const children: ChildProcess[] = [];
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(children.splice(0).map((child) => stop(child)));
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('never serves a partial beacon-settings file while writes overlap', async () => {
    const beacon = await startBeacon();
    children.push(beacon.child);
    dirs.push(beacon.dir);

    const base = `http://127.0.0.1:${beacon.port}`;
    const paired = await fetch(`${base}/beacon-auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: beacon.code, label: 'settings race' }),
    });
    expect(paired.status).toBe(200);
    const { token } = await paired.json() as { token: string };
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    const url = `${base}/beacon-data/beacon-settings`;
    const bodies = [
      settingsBody('media_player.kitchen', PAD_KITCHEN),
      settingsBody('media_player.den', PAD_DEN),
    ];

    const torn: string[] = [];
    let writing = true;
    const readers = Array.from({ length: 4 }, () => (async () => {
      while (writing) {
        try {
          const [remote, local] = await Promise.all([
            fetch(url, { headers }).then(async (res) => {
              const text = await res.text();
              return { status: res.status, text };
            }),
            readFile(join(beacon.dataDir, 'beacon-settings.json'), 'utf8').catch((err: NodeJS.ErrnoException) => {
              if (err.code === 'ENOENT') return null;
              throw err;
            }),
          ]);
          if (remote.status === 200 && remote.text !== 'null') {
            try {
              assertCompleteSettings(remote.text);
            } catch (err) {
              torn.push(`GET ${err instanceof Error ? err.message : 'invalid'}`);
            }
          } else if (remote.status !== 200) {
            torn.push(`GET status ${remote.status}`);
          }
          if (local !== null) {
            try {
              assertCompleteSettings(local);
            } catch (err) {
              torn.push(`file ${err instanceof Error ? err.message : 'invalid'}`);
            }
          }
        } catch (err) {
          torn.push(err instanceof Error ? err.message : 'read failed');
        }
      }
    })());

    const writers = Array.from({ length: 3 }, async (_, worker) => {
      for (let i = 0; i < 8; i += 1) {
        const body = bodies[(worker + i) % bodies.length];
        const res = await fetch(url, { method: 'PUT', headers, body });
        if (!res.ok) torn.push(`PUT ${res.status} ${await res.text()}`);
      }
    });

    await Promise.all(writers);
    writing = false;
    await Promise.all(readers);

    const finalBody = await readFile(join(beacon.dataDir, 'beacon-settings.json'), 'utf8');
    assertCompleteSettings(finalBody);
    expect(torn, torn.slice(0, 5).join('\n')).toEqual([]);
  });
});
