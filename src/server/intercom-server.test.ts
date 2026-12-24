import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import { mkdtemp, mkdir, readFile, readdir, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SECRET = 'beacon-sdp-marker-9f3c2a';
const ICE = 'beacon-ice-marker-9f3c2a';

interface Running {
  child: ChildProcess;
  port: number;
  code: string;
  logs: { text: string };
  dataDir: string;
}

interface SocketClient {
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
}

async function startBeacon(env: Record<string, string>): Promise<Running> {
  const dir = await mkdtemp(join(tmpdir(), 'beacon-intercom-'));
  const dataDir = join(dir, 'data');
  const dist = join(dir, 'dist');
  await mkdir(dataDir, { recursive: true });
  await mkdir(dist, { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Beacon</title>');
  await cp(join(root, 'server.cjs'), join(dir, 'server.cjs'));
  await cp(join(root, 'lib'), join(dir, 'lib'), { recursive: true });
  const child = spawn(process.execPath, ['server.cjs'], {
    cwd: dir,
    env: {
      ...process.env,
      ...env,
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
  return { child, port, code: codeMatch[1], logs, dataDir };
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

function upgrade(port: number, headers: Record<string, string> = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/beacon-ws/intercom',
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', ...headers },
    });
    request.on('upgrade', () => reject(new Error('unauthenticated intercom upgrade was accepted')));
    request.on('response', (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve(`${res.statusCode} ${Buffer.concat(chunks).toString('utf8')}`));
    });
    request.on('error', reject);
    request.end();
  });
}

async function pair(base: string, code: string, label: string) {
  const res = await fetch(`${base}/beacon-auth/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: code, label }),
  });
  expect(res.status).toBe(200);
  return await res.json() as { token: string; device: { id: string; label: string } };
}

function connect(port: number, token: string, how: 'query' | 'bearer' | 'cookie'): Promise<SocketClient> {
  const url = how === 'query'
    ? `ws://127.0.0.1:${port}/beacon-ws/intercom?session=${encodeURIComponent(token)}`
    : `ws://127.0.0.1:${port}/beacon-ws/intercom`;
  const headers: Record<string, string> = {};
  if (how === 'bearer') headers.Authorization = `Bearer ${token}`;
  if (how === 'cookie') headers.Cookie = `beacon_session=${encodeURIComponent(token)}`;
  const ws = new WebSocket(url, { headers });
  const messages: Array<Record<string, unknown>> = [];
  ws.on('message', (data) => {
    messages.push(JSON.parse(data.toString()) as Record<string, unknown>);
  });
  ws.on('error', () => { /* close carries the failure */ });
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

async function until(read: () => Record<string, unknown> | undefined, label: string) {
  const start = Date.now();
  while (Date.now() - start < 4000) {
    const found = read();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function dumpData(dir: string): Promise<string> {
  const names = await readdir(dir);
  const parts: string[] = [];
  for (const name of names) {
    parts.push(await readFile(join(dir, name), 'utf8').catch(() => ''));
  }
  return parts.join('\n');
}

describe('intercom signaling on the Beacon server', { timeout: 40_000 }, () => {
  const children: ChildProcess[] = [];
  const sockets: WebSocket[] = [];

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.close();
    await Promise.all(children.splice(0).map((child) => stop(child)));
  });

  it('rejects unpaired clients and access tokens, then routes a call only to the peer', async () => {
    const beacon = await startBeacon({
      BEACON_INTERCOM_STUN: 'turn:evil.example:3478, stun:stun.example:19302',
    });
    children.push(beacon.child);
    const base = `http://127.0.0.1:${beacon.port}`;

    const unpaired = await upgrade(beacon.port, {
      'X-Ingress-Path': '/api/hassio_ingress/not-a-real-token',
      'X-Forwarded-For': '172.30.32.2',
      'X-Hass-Source': 'core',
    });
    expect(unpaired).toContain('401');
    expect(unpaired).toContain('pairing_required');

    const config = await fetch(`${base}/beacon-api/intercom/config`);
    expect(config.status).toBe(401);
    expect(await config.json()).toEqual({ error: 'pairing_required' });

    const kitchen = await pair(base, beacon.code, 'Kitchen');
    const tokenRes = await fetch(`${base}/beacon-auth/access-tokens`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${kitchen.token}`,
      },
      body: JSON.stringify({ label: 'automation' }),
    });
    expect(tokenRes.status).toBe(200);
    const access = await tokenRes.json() as { token: string };
    const tokenUpgrade = await upgrade(beacon.port, { Authorization: `Bearer ${access.token}` });
    expect(tokenUpgrade).toContain('401');
    expect(tokenUpgrade).toContain('device_session_required');

    const tokenPut = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${access.token}`,
      },
      body: JSON.stringify({ allowPopIn: true, cameraEnabled: true }),
    });
    expect(tokenPut.status).toBe(403);
    expect(await tokenPut.json()).toEqual({ error: 'device_session_required' });

    const den = await pair(base, beacon.code, 'Den');
    const hall = await pair(base, beacon.code, 'Hall');
    const kitchenWs = await connect(beacon.port, kitchen.token, 'query');
    const denWs = await connect(beacon.port, den.token, 'cookie');
    const hallWs = await connect(beacon.port, hall.token, 'bearer');
    sockets.push(kitchenWs.ws, denWs.ws, hallWs.ws);

    const hello = await until(() => kitchenWs.messages.find((message) => message.type === 'hello'), 'hello');
    expect(hello).toMatchObject({
      deviceId: kitchen.device.id,
      label: 'Kitchen',
      stunUrls: ['stun:stun.example:19302'],
      screen: { allowPopIn: false, cameraEnabled: true, kid: false },
    });
    expect(JSON.stringify(hello)).not.toContain('turn:');
    expect(JSON.stringify(hello)).not.toContain('credential');
    await until(() => denWs.messages.find((message) => message.type === 'hello'), 'den hello');
    await until(() => hallWs.messages.find((message) => message.type === 'hello'), 'hall hello');

    const closeKitchenCamera = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${kitchen.token}`,
      },
      body: JSON.stringify({ cameraEnabled: false }),
    });
    expect(closeKitchenCamera.status).toBe(200);

    kitchenWs.ws.send(JSON.stringify({
      type: 'invite',
      callId: 'call-closed',
      targetDeviceId: den.device.id,
      dropIn: true,
    }));
    const closedCamera = await until(
      () => kitchenWs.messages.find((message) => message.type === 'error' && message.callId === 'call-closed'),
      'camera off',
    );
    expect(closedCamera).toMatchObject({ code: 'camera_off' });
    expect(denWs.messages.some((message) => message.callId === 'call-closed')).toBe(false);

    kitchenWs.ws.send(JSON.stringify({
      type: 'invite',
      callId: 'call-route1',
      targetDeviceId: den.device.id,
      dropIn: false,
      fromDeviceId: hall.device.id,
      sdp: SECRET,
    }));
    const invite = await until(
      () => denWs.messages.find((message) => message.type === 'invite'),
      'invite',
    );
    expect(invite).toMatchObject({
      callId: 'call-route1',
      fromDeviceId: kitchen.device.id,
      fromLabel: 'Kitchen',
      dropIn: false,
    });
    expect(JSON.stringify(invite)).not.toContain(SECRET);
    const ringing = await until(
      () => kitchenWs.messages.find((message) => message.type === 'ringing'),
      'ringing',
    );
    expect(ringing).toMatchObject({ dropIn: false, popInDowngraded: false });
    expect(hallWs.messages.some((message) => message.type === 'invite')).toBe(false);

    kitchenWs.ws.send(JSON.stringify({ type: 'offer', callId: 'call-route1', sdp: SECRET }));
    const tooSoon = await until(
      () => kitchenWs.messages.find((message) => message.type === 'error' && message.code === 'not_in_call'),
      'offer before accept',
    );
    expect(tooSoon).toMatchObject({ callId: 'call-route1' });
    expect(denWs.messages.some((message) => message.type === 'offer')).toBe(false);
    expect(JSON.stringify(hallWs.messages)).not.toContain(SECRET);

    denWs.ws.send(JSON.stringify({ type: 'accept', callId: 'call-route1' }));
    await until(() => kitchenWs.messages.find((message) => message.type === 'accept'), 'accept');
    kitchenWs.ws.send(JSON.stringify({ type: 'offer', callId: 'call-route1', sdp: SECRET }));
    const offer = await until(() => denWs.messages.find((message) => message.type === 'offer'), 'offer');
    expect(offer).toMatchObject({ fromDeviceId: kitchen.device.id, sdp: SECRET });
    expect(hallWs.messages.some((message) => message.type === 'offer' || message.type === 'ice')).toBe(false);

    denWs.ws.send(JSON.stringify({ type: 'answer', callId: 'call-route1', sdp: `v=0 ${SECRET}` }));
    await until(() => kitchenWs.messages.find((message) => message.type === 'answer'), 'answer');
    kitchenWs.ws.send(JSON.stringify({
      type: 'ice',
      callId: 'call-route1',
      candidate: { candidate: ICE, sdpMid: '0', sdpMLineIndex: 0 },
    }));
    const ice = await until(() => denWs.messages.find((message) => message.type === 'ice'), 'ice');
    expect(ice).toMatchObject({ fromDeviceId: kitchen.device.id });
    expect(JSON.stringify(hallWs.messages)).not.toContain(ICE);
    expect(JSON.stringify(hallWs.messages)).not.toContain(SECRET);

    const video = `v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n${SECRET}\r\n`;
    kitchenWs.ws.send(JSON.stringify({ type: 'offer', callId: 'call-route1', sdp: video }));
    const videoBlocked = await until(
      () => kitchenWs.messages.find((message) => message.code === 'camera_off' && message.callId === 'call-route1'),
      'video blocked',
    );
    expect(videoBlocked).toMatchObject({ type: 'error' });
    expect(denWs.messages.filter((message) => message.type === 'offer')).toHaveLength(1);

    kitchenWs.ws.send(JSON.stringify({
      type: 'ice',
      callId: 'call-route1',
      candidate: { candidate: `${ICE} typ relay`, sdpMid: '0', sdpMLineIndex: 0 },
    }));
    const relayBlocked = await until(
      () => kitchenWs.messages.find((message) => message.code === 'relay_forbidden'),
      'relay blocked',
    );
    expect(relayBlocked).toMatchObject({ callId: 'call-route1' });
    expect(JSON.stringify(denWs.messages)).not.toContain('typ relay');

    const ownKid = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${kitchen.token}`,
      },
      body: JSON.stringify({ kid: false }),
    });
    expect(ownKid.status).toBe(403);

    const markKid = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${kitchen.token}`,
      },
      body: JSON.stringify({ deviceId: hall.device.id, kid: true }),
    });
    expect(markKid.status).toBe(200);
    expect(await markKid.json()).toMatchObject({ deviceId: hall.device.id, screen: { kid: true } });

    const forbidden = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hall.token}`,
      },
      body: JSON.stringify({ deviceId: den.device.id, allowPopIn: true, cameraEnabled: true }),
    });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: 'forbidden' });

    const clearKid = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hall.token}`,
      },
      body: JSON.stringify({ kid: false }),
    });
    expect(clearKid.status).toBe(403);

    const openKitchen = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${kitchen.token}`,
      },
      body: JSON.stringify({ cameraEnabled: true }),
    });
    expect(openKitchen.status).toBe(200);
    const allowed = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${den.token}`,
      },
      body: JSON.stringify({ allowPopIn: true, cameraEnabled: true }),
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({
      deviceId: den.device.id,
      screen: { allowPopIn: true, cameraEnabled: true, kid: false },
    });

    denWs.ws.send(JSON.stringify({ type: 'hangup', callId: 'call-route1' }));
    await until(
      () => kitchenWs.messages.find((message) => message.type === 'hangup' && message.callId === 'call-route1'),
      'hangup',
    );

    kitchenWs.ws.send(JSON.stringify({
      type: 'invite',
      callId: 'call-route2',
      targetDeviceId: den.device.id,
      dropIn: true,
    }));
    const popIn = await until(
      () => denWs.messages.find((message) => message.type === 'invite' && message.callId === 'call-route2'),
      'pop in',
    );
    expect(popIn).toMatchObject({ dropIn: true, fromDeviceId: kitchen.device.id });
    const autoAccept = await until(
      () => kitchenWs.messages.find((message) => message.type === 'accept' && message.callId === 'call-route2'),
      'pop in accept',
    );
    expect(autoAccept).toMatchObject({ dropIn: true });
    expect(hallWs.messages.some((message) => message.callId === 'call-route2')).toBe(false);

    hallWs.ws.send(JSON.stringify({
      type: 'invite',
      callId: 'call-kidpop',
      targetDeviceId: den.device.id,
      dropIn: true,
    }));
    const kidBlocked = await until(
      () => hallWs.messages.find((message) => message.code === 'kid_cannot_pop_in'),
      'kid pop in',
    );
    expect(kidBlocked).toMatchObject({ callId: 'call-kidpop' });
    expect(denWs.messages.some((message) => message.callId === 'call-kidpop')).toBe(false);

    hallWs.ws.send(JSON.stringify({
      type: 'invite',
      callId: 'call-kidring',
      targetDeviceId: den.device.id,
      dropIn: false,
    }));
    const kidCall = await until(
      () => hallWs.messages.find((message) => message.code === 'busy' && message.callId === 'call-kidring'),
      'kid call',
    );
    expect(kidCall).toMatchObject({ type: 'error' });
    expect(hallWs.messages.some((message) => message.code === 'kid_cannot_pop_in' && message.callId === 'call-kidring')).toBe(false);

    denWs.ws.send(JSON.stringify({ type: 'hangup', callId: 'call-route2' }));
    await until(
      () => kitchenWs.messages.find((message) => message.type === 'hangup' && message.callId === 'call-route2'),
      'pop in hangup',
    );
    const remoteEnable = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${kitchen.token}`,
      },
      body: JSON.stringify({ deviceId: den.device.id, allowPopIn: true, cameraEnabled: true }),
    });
    expect(remoteEnable.status).toBe(403);
    const remoteOff = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${kitchen.token}`,
      },
      body: JSON.stringify({ deviceId: den.device.id, cameraEnabled: false }),
    });
    expect(remoteOff.status).toBe(200);
    kitchenWs.ws.send(JSON.stringify({
      type: 'invite',
      callId: 'call-liveoff',
      targetDeviceId: den.device.id,
      dropIn: true,
    }));
    const liveOff = await until(
      () => kitchenWs.messages.find((message) => message.code === 'camera_off' && message.callId === 'call-liveoff'),
      'live camera off',
    );
    expect(liveOff).toMatchObject({ type: 'error' });
    expect(denWs.messages.some((message) => message.callId === 'call-liveoff')).toBe(false);

    const stored = await dumpData(beacon.dataDir);
    expect(stored).not.toContain(SECRET);
    expect(stored).not.toContain(ICE);
    expect(beacon.logs.text).not.toContain(SECRET);
    expect(beacon.logs.text).not.toContain(ICE);
    expect(stored).toContain(kitchen.device.id);

    const closed = new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('oversized signaling frame stayed open')), 4000);
      kitchenWs.ws.once('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
    kitchenWs.ws.send('x'.repeat(20_000));
    expect(await closed).toBe(1009);
  });

  it('rate limits signaling messages per device and does not deliver the extra invite', async () => {
    const beacon = await startBeacon({
      BEACON_INTERCOM_MAX_PER_WINDOW: '2',
      BEACON_INTERCOM_WINDOW_MS: '60000',
    });
    children.push(beacon.child);
    const base = `http://127.0.0.1:${beacon.port}`;
    const kitchen = await pair(base, beacon.code, 'Kitchen');
    const den = await pair(base, beacon.code, 'Den');
    const caller = await connect(beacon.port, kitchen.token, 'bearer');
    const callee = await connect(beacon.port, den.token, 'bearer');
    sockets.push(caller.ws, callee.ws);
    await until(() => callee.messages.find((message) => message.type === 'hello'), 'den hello');
    const offline = 'e'.repeat(32);

    caller.ws.send(JSON.stringify({ type: 'invite', callId: 'call-rate01', targetDeviceId: offline }));
    caller.ws.send(JSON.stringify({ type: 'invite', callId: 'call-rate02', targetDeviceId: offline }));
    caller.ws.send(JSON.stringify({ type: 'invite', callId: 'call-rate03', targetDeviceId: den.device.id }));
    const limited = await until(
      () => caller.messages.find((message) => message.code === 'rate_limited'),
      'rate limit',
    );
    expect(limited).toMatchObject({ type: 'error', code: 'rate_limited' });
    expect(caller.messages.filter((message) => message.code === 'unknown_device')).toHaveLength(2);
    expect(callee.messages.some((message) => message.type === 'invite')).toBe(false);

    const again = await connect(beacon.port, kitchen.token, 'bearer');
    sockets.push(again.ws);
    await until(() => again.messages.find((message) => message.type === 'hello'), 'reconnected');
    again.ws.send(JSON.stringify({ type: 'invite', callId: 'call-rate04', targetDeviceId: den.device.id }));
    const stillLimited = await until(
      () => again.messages.find((message) => message.code === 'rate_limited'),
      'rate limit after reconnect',
    );
    expect(stillLimited).toMatchObject({ code: 'rate_limited' });
    expect(callee.messages.some((message) => message.type === 'invite')).toBe(false);
  });
});
