import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// #430: camera snapshots go through Beacon with the server token. The public
// /api/camera_proxy allowlist stays closed.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const beaconPort = 18767;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

let dataDir = '';
let runDir = '';
let ha: http.Server;
let child: ChildProcess | null = null;
let sessionToken = '';
const httpHits: Array<{ url: string; authorization: string }> = [];

function request(method: string, requestPath: string, body?: unknown): Promise<{
  status: number;
  type: string;
  cache: string;
  body: Buffer;
}> {
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const headers: Record<string, string> = {};
  if (sessionToken) headers.authorization = `Bearer ${sessionToken}`;
  if (payload) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = String(payload.length);
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: beaconPort, path: requestPath, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode || 0,
        type: String(res.headers['content-type'] || ''),
        cache: String(res.headers['cache-control'] || ''),
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('camera snapshots through Beacon\'s server (#430)', () => {
  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'beacon-camera-'));
    ha = http.createServer((req, res) => {
      httpHits.push({
        url: req.url || '',
        authorization: String(req.headers.authorization || ''),
      });
      if ((req.url || '') === '/api/camera_proxy/camera.front_door') {
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': String(JPEG.length) });
        res.end(JPEG);
        return;
      }
      if ((req.url || '') === '/api/camera_proxy/camera.playlist') {
        res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
        res.end('#EXTM3U');
        return;
      }
      if ((req.url || '') === '/api/camera_proxy/camera.denied') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Invalid token' }));
        return;
      }
      res.writeHead(404);
      res.end('404: Not Found');
    });
    await new Promise<void>((resolve) => ha.listen(0, '127.0.0.1', () => resolve()));
    const address = ha.address();
    if (!address || typeof address === 'string') throw new Error('mock Home Assistant did not bind');

    runDir = await mkdtemp(path.join(tmpdir(), 'beacon-camera-server-'));
    await cp(path.join(root, 'server.cjs'), path.join(runDir, 'server.cjs'));
    await cp(path.join(root, 'lib'), path.join(runDir, 'lib'), { recursive: true });
    child = spawn(process.execPath, ['server.cjs'], {
      cwd: runDir,
      env: {
        ...process.env,
        NODE_PATH: path.join(root, 'node_modules'),
        HA_URL: `http://127.0.0.1:${address.port}`,
        HA_TOKEN: 'test-token',
        SUPERVISOR_TOKEN: '',
        BEACON_DATA: dataDir,
        BEACON_PORT: String(beaconPort),
        BEACON_DISABLE_JOBS: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const log: Buffer[] = [];
    child.stdout?.on('data', (c) => log.push(c));
    child.stderr?.on('data', (c) => log.push(c));
    const deadline = Date.now() + 5000;
    while (!Buffer.concat(log).toString('utf8').includes('Beacon server listening')) {
      if (child.exitCode != null || Date.now() > deadline) {
        throw new Error(`Beacon server did not start:\n${Buffer.concat(log).toString('utf8')}`);
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    const code = /Beacon pairing code: (\d{6})/.exec(Buffer.concat(log).toString('utf8'));
    if (!code) throw new Error('pairing code missing');
    const paired = await request('POST', '/beacon-auth/pair', { secret: code[1], label: 'camera test' });
    sessionToken = String(JSON.parse(paired.body.toString()).token);
  }, 15000);

  afterAll(async () => {
    if (child && child.exitCode == null) {
      child.kill('SIGTERM');
      await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 1000))]);
    }
    if (ha) await new Promise<void>((resolve) => ha.close(() => resolve()));
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
    if (runDir) await rm(runDir, { recursive: true, force: true });
  });

  it('fetches camera_proxy with the server token and returns the image', async () => {
    const image = await request('GET', '/beacon-api/ha-camera/camera.front_door?t=1');
    expect(image.status).toBe(200);
    expect(image.type).toBe('image/jpeg');
    expect(image.cache).toBe('no-store');
    expect(image.body.equals(JPEG)).toBe(true);
    expect(httpHits.at(-1)).toEqual({
      url: '/api/camera_proxy/camera.front_door',
      authorization: 'Bearer test-token',
    });
  });

  it('rejects a non-image camera response', async () => {
    const res = await request('GET', '/beacon-api/ha-camera/camera.playlist');
    expect(res.status).toBe(415);
  });

  it('maps a rejected Home Assistant token to 502, not Beacon 401', async () => {
    const res = await request('GET', '/beacon-api/ha-camera/camera.denied');
    expect(res.status).toBe(502);
    expect(JSON.parse(res.body.toString())).toEqual({ error: 'Camera unavailable' });
  });

  it('rejects a session query on the camera path', async () => {
    const res = await request('GET', `/beacon-api/ha-camera/camera.front_door?t=1&session=${encodeURIComponent(sessionToken)}`);
    expect(res.status).toBe(404);
  });

  it('rejects a non-camera entity', async () => {
    expect((await request('GET', '/beacon-api/ha-camera/light.kitchen')).status).toBe(404);
    expect((await request('GET', '/api/camera_proxy/camera.front_door')).status).toBe(403);
  });

  it('needs a paired session', async () => {
    const saved = sessionToken;
    sessionToken = '';
    const res = await request('GET', '/beacon-api/ha-camera/camera.front_door');
    sessionToken = saved;
    expect(res.status).toBe(401);
  });
});
