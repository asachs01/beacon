#!/usr/bin/env node
/**
 * HTTP-layer proof for direct-HA camera stills (#430 PR C).
 *
 * Starts a stub Home Assistant that serves /api/camera_proxy with a Bearer
 * requirement and NO Access-Control-* headers. Then fetches the still the
 * same way CapacitorHttp would (platform HTTP, not WebView CORS): Authorization
 * header only, never a token in the URL. Writes the JPEG and a log under
 * artifacts/ for the PR.
 *
 * This is not a full Capacitor emulator run (this agent VM has no /dev/kvm).
 * Native Capacitor direct-HA camera mode stays gated in the app until an
 * Android emulator / iOS simulator proof is attached. iOS is unverified.
 */
import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = process.env.CAMERA_PROOF_ARTIFACT_DIR
  || path.join(root, 'scripts/native-camera-http-proof/artifacts');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const TOKEN = 'llat-proof-token';
const ENTITY = 'camera.proof';

const lines = [];
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  lines.push(line);
  console.log(line);
}

await mkdir(outDir, { recursive: true });

const ha = http.createServer((req, res) => {
  // Deliberately omit CORS headers so a WebView fetch would fail cross-origin.
  const auth = String(req.headers.authorization || '');
  const url = req.url || '';
  log(`stub HA ${req.method} ${url} auth=${auth ? 'present' : 'missing'}`);
  if (url.startsWith(`/api/camera_proxy/${ENTITY}`) && auth === `Bearer ${TOKEN}`) {
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': String(JPEG.length) });
    res.end(JPEG);
    return;
  }
  if (url.startsWith('/api/camera_proxy/')) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Unauthorized' }));
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

await new Promise((resolve) => ha.listen(0, '127.0.0.1', resolve));
const { port } = ha.address();
const plannedUrl = `http://127.0.0.1:${port}/api/camera_proxy/${ENTITY}?t=1`;
log(`stub HA listening on ${port}`);
log(`planned URL (no token): ${plannedUrl}`);

const denied = await fetch(plannedUrl, { cache: 'no-store' });
log(`without Bearer → HTTP ${denied.status}`);
if (denied.status === 200) {
  throw new Error('stub accepted an unauthenticated camera_proxy request');
}

const ok = await fetch(plannedUrl, {
  cache: 'no-store',
  headers: { Authorization: `Bearer ${TOKEN}` },
});
const type = ok.headers.get('content-type') || '';
const body = Buffer.from(await ok.arrayBuffer());
log(`with Bearer → HTTP ${ok.status} type=${type} bytes=${body.length}`);
if (ok.status !== 200 || !type.startsWith('image/') || !body.equals(JPEG)) {
  throw new Error('Bearer camera_proxy fetch failed');
}

const jpegPath = path.join(outDir, 'camera-proof.jpg');
const logPath = path.join(outDir, 'camera-proof.log');
await writeFile(jpegPath, body);
await writeFile(logPath, `${lines.join('\n')}\n`, 'utf8');
log(`wrote ${jpegPath}`);
log(`wrote ${logPath}`);
log('RESULT: CapacitorHttp-equivalent platform HTTP fetch succeeded without CORS headers');
log('RESULT: Native Capacitor UI gate remains on until emulator/device proof');
log('RESULT: iOS unverified');

ha.close();
await writeFile(logPath, `${lines.join('\n')}\n`, 'utf8');
