import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';

// #174: Home Assistant has no REST media_source browse route. Beacon's
// server must browse and resolve over the WebSocket API, then serve the
// signed /media/ file to a browser outside ingress.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const beaconPort = 18766;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

let dataDir = '';
let runDir = '';
let ha: http.Server;
let wss: WebSocketServer;
let child: ChildProcess | null = null;
let sessionToken = '';
const wsCommands: Array<Record<string, unknown>> = [];
const httpHits: string[] = [];

function request(method: string, requestPath: string, body?: unknown): Promise<{ status: number; type: string; body: Buffer }> {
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
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('photo browsing through Beacon\'s server (#174)', () => {
  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'beacon-photos-'));
    ha = http.createServer((req, res) => {
      httpHits.push(req.url || '');
      if ((req.url || '').startsWith('/media/local/Pictures/a.jpg?authSig=')) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': String(JPEG.length) });
        res.end(JPEG);
        return;
      }
      res.writeHead(404);
      res.end('404: Not Found');
    });
    wss = new WebSocketServer({ server: ha, path: '/api/websocket' });
    wss.on('connection', (socket) => {
      socket.send(JSON.stringify({ type: 'auth_required' }));
      socket.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'auth') {
          socket.send(JSON.stringify({ type: msg.access_token === 'test-token' ? 'auth_ok' : 'auth_invalid' }));
          return;
        }
        wsCommands.push(msg);
        if (msg.type === 'media_source/browse_media') {
          socket.send(JSON.stringify({
            id: msg.id, type: 'result', success: true, result: {
              children: [
                { media_content_id: 'media-source://media_source/local/Pictures/a.jpg', title: 'a.jpg', media_content_type: 'image/jpeg', can_expand: false },
                { media_content_id: 'media-source://media_source/local/Pictures/2024', title: '2024', media_content_type: '', can_expand: true },
              ],
            },
          }));
          return;
        }
        if (msg.type === 'media_source/resolve_media') {
          socket.send(JSON.stringify({
            id: msg.id, type: 'result', success: true,
            result: { url: '/media/local/Pictures/a.jpg?authSig=signed', mime_type: 'image/jpeg' },
          }));
        }
      });
    });
    await new Promise<void>((resolve) => ha.listen(0, '127.0.0.1', () => resolve()));
    const address = ha.address();
    if (!address || typeof address === 'string') throw new Error('mock Home Assistant did not bind');

    runDir = await mkdtemp(path.join(tmpdir(), 'beacon-server-'));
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
    const paired = await request('POST', '/beacon-auth/pair', { secret: code[1], label: 'photos test' });
    sessionToken = String(JSON.parse(paired.body.toString()).token);
  }, 15000);

  afterAll(async () => {
    if (child && child.exitCode == null) {
      child.kill('SIGTERM');
      await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 1000))]);
    }
    wss?.close();
    if (ha) await new Promise<void>((resolve) => ha.close(() => resolve()));
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
    if (runDir) await rm(runDir, { recursive: true, force: true });
  });

  it('browses and resolves over the WebSocket API and serves the signed photo', async () => {
    const listed = await request('POST', '/beacon-action/media-photos', {
      media_content_id: 'media-source://media_source/local/Pictures',
      resolve: true,
    });
    expect(listed.status).toBe(200);
    const json = JSON.parse(listed.body.toString());
    expect(json.children.map((c: { title: string }) => c.title)).toEqual(['2024']);
    expect(json.photos).toEqual([{
      url: '/beacon-api/ha-media/media/local/Pictures/a.jpg?authSig=signed',
      caption: 'a.jpg',
      via: 'beacon',
    }]);
    expect(wsCommands.map((c) => c.type)).toEqual(['media_source/browse_media', 'media_source/resolve_media']);
    expect(httpHits.some((u) => u.startsWith('/api/media_source/'))).toBe(false);

    const image = await request('GET', json.photos[0].url);
    expect(image.status).toBe(200);
    expect(image.type).toBe('image/jpeg');
    expect(image.body.equals(JPEG)).toBe(true);
    expect(httpHits.at(-1)).toBe('/media/local/Pictures/a.jpg?authSig=signed');
  });

  it('rejects a non media-source id and unsigned media paths', async () => {
    expect((await request('POST', '/beacon-action/media-photos', { media_content_id: '/media/Pictures' })).status).toBe(400);
    expect((await request('GET', '/beacon-api/ha-media/media/local/Pictures/a.jpg')).status).toBe(404);
    expect((await request('GET', '/beacon-api/ha-media/api/config?authSig=x')).status).toBe(404);
  });

  it('needs a paired session', async () => {
    const saved = sessionToken;
    sessionToken = '';
    const res = await request('POST', '/beacon-action/media-photos', { media_content_id: '' });
    sessionToken = saved;
    expect(res.status).toBe(401);
  });
});
