import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  HTTP_PORT,
  HTTPS_PORT,
  createRequestServers,
  openListeners,
  readTlsIdentity,
  resolveTlsListen,
  selectedServers,
  tlsEnvFromAddonOptions,
} from '../../lib/tls-listen.cjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

function writeCert(dir: string): { cert: string; key: string } {
  const cert = path.join(dir, 'fullchain.pem');
  const key = path.join(dir, 'privkey.pem');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'ec',
    '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-keyout', key,
    '-out', cert,
    '-days', '1',
    '-nodes',
    '-subj', '/CN=localhost',
  ], { stdio: 'ignore' });
  return { cert, key };
}

function listen(server: http.Server | https.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('no port'));
        return;
      }
      resolve(address.port);
    });
  });
}

function close(server: http.Server | https.Server | null): Promise<void> {
  if (!server) return Promise.resolve();
  return new Promise((resolve) => server.close(() => resolve()));
}

function textRequest(protocol: 'http' | 'https', port: number, requestPath: string): Promise<{ status: number; body: string }> {
  const lib = protocol === 'https' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request({
      hostname: '127.0.0.1',
      port,
      path: requestPath,
      method: 'GET',
      rejectUnauthorized: false,
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.setTimeout(2000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function upgradeRequest(protocol: 'http' | 'https', port: number): Promise<number> {
  const lib = protocol === 'https' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request({
      hostname: '127.0.0.1',
      port,
      path: '/socket',
      method: 'GET',
      rejectUnauthorized: false,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
      },
    });
    req.on('upgrade', (res, socket) => {
      socket.end();
      resolve(res.statusCode || 101);
    });
    req.on('response', (res) => {
      res.resume();
      resolve(res.statusCode || 0);
    });
    req.setTimeout(2000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

describe('add-on ssl options', () => {
  it('maps ssl, certfile, and keyfile onto /ssl paths', () => {
    expect(tlsEnvFromAddonOptions({
      ssl: 'false',
      certfile: 'fullchain.pem',
      keyfile: 'privkey.pem',
    })).toEqual({
      error: null,
      BEACON_SSL: 'false',
      BEACON_SSL_CERT: '',
      BEACON_SSL_KEY: '',
    });

    expect(tlsEnvFromAddonOptions({ ssl: true })).toEqual({
      error: null,
      BEACON_SSL: 'true',
      BEACON_SSL_CERT: '/ssl/fullchain.pem',
      BEACON_SSL_KEY: '/ssl/privkey.pem',
    });

    expect(tlsEnvFromAddonOptions({
      ssl: 'true',
      certfile: 'live/fullchain.pem',
      keyfile: 'live/privkey.pem',
    })).toMatchObject({
      error: null,
      BEACON_SSL_CERT: '/ssl/live/fullchain.pem',
      BEACON_SSL_KEY: '/ssl/live/privkey.pem',
    });
  });

  it('rejects certificate names that leave /ssl', () => {
    for (const certfile of ['../fullchain.pem', '/etc/passwd', 'live/../../privkey.pem', '']) {
      const result = tlsEnvFromAddonOptions({
        ssl: 'true',
        certfile,
        keyfile: certfile === '' ? '' : 'privkey.pem',
      });
      if (certfile === '') {
        expect(result.error).toBeNull();
        expect(result.BEACON_SSL_CERT).toBe('/ssl/fullchain.pem');
        expect(result.BEACON_SSL_KEY).toBe('/ssl/privkey.pem');
        continue;
      }
      expect(result.error).toMatch(/not allowed/);
      expect(result.BEACON_SSL).toBe('true');
    }
  });

  it('declares the options, the /ssl mount, and port 3443 in the add-on manifest', () => {
    const yaml = readFileSync(path.join(root, 'beacon/config.yaml'), 'utf8');
    expect(yaml).toMatch(/^ {2}ssl: false$/m);
    expect(yaml).toMatch(/^ {2}certfile: fullchain\.pem$/m);
    expect(yaml).toMatch(/^ {2}keyfile: privkey\.pem$/m);
    expect(yaml).toMatch(/^ {2}ssl: bool$/m);
    expect(yaml).toMatch(/^ {2}certfile: str$/m);
    expect(yaml).toMatch(/^ {2}keyfile: str$/m);
    expect(yaml).toMatch(/^ {2}- ssl:ro$/m);
    expect(yaml).toMatch(/^ {2}3443\/tcp: null$/m);
    expect(yaml).toContain('ingress_port: 3000');
  });
});

describe('TLS listen plan', () => {
  it('keeps plain HTTP on port 3000 when ssl is off', () => {
    const plan = resolveTlsListen({});
    expect(plan.error).toBeNull();
    expect(plan.https).toBe(false);
    expect(selectedServers(plan)).toEqual([{ protocol: 'http', port: HTTP_PORT }]);
    expect(HTTP_PORT).toBe(3000);
    expect(HTTPS_PORT).toBe(3443);

    const forcedOff = resolveTlsListen({
      BEACON_SSL: 'false',
      BEACON_SSL_CERT: '/certs/fullchain.pem',
      BEACON_SSL_KEY: '/certs/privkey.pem',
    });
    expect(forcedOff.https).toBe(false);
    expect(forcedOff.error).toBeNull();
    expect(selectedServers(forcedOff)).toEqual([{ protocol: 'http', port: 3000 }]);
  });

  it('selects HTTP on 3000 and HTTPS on 3443 when certificates are configured', () => {
    const fromPaths = resolveTlsListen({
      BEACON_SSL_CERT: '/certs/fullchain.pem',
      BEACON_SSL_KEY: '/certs/privkey.pem',
    });
    expect(fromPaths.error).toBeNull();
    expect(selectedServers(fromPaths)).toEqual([
      { protocol: 'http', port: 3000 },
      { protocol: 'https', port: 3443 },
    ]);

    const fromFlag = resolveTlsListen({
      BEACON_SSL: 'true',
      BEACON_SSL_CERT: '/ssl/fullchain.pem',
      BEACON_SSL_KEY: '/ssl/privkey.pem',
      BEACON_SSL_PORT: '8443',
    });
    expect(selectedServers(fromFlag)).toEqual([
      { protocol: 'http', port: 3000 },
      { protocol: 'https', port: 8443 },
    ]);
  });

  it('does not select an HTTP-only server when HTTPS was requested but is incomplete', () => {
    const plan = resolveTlsListen({ BEACON_SSL: 'true' });
    expect(plan.https).toBe(true);
    expect(plan.error).toMatch(/will not fall back to plain HTTP/);
    expect(selectedServers(plan)).toEqual([]);
    const created = createRequestServers(() => {}, () => {}, plan, null);
    expect(created.error).toBeTruthy();
    expect(created.httpServer).toBeNull();
    expect(created.httpsServer).toBeNull();

    const onePath = resolveTlsListen({ BEACON_SSL_CERT: '/certs/fullchain.pem' });
    expect(onePath.error).toMatch(/must both be set/);
    expect(selectedServers(onePath)).toEqual([]);

    const samePort = resolveTlsListen({
      BEACON_SSL: '1',
      BEACON_SSL_CERT: '/certs/fullchain.pem',
      BEACON_SSL_KEY: '/certs/privkey.pem',
      BEACON_PORT: '3443',
      BEACON_SSL_PORT: '3443',
    });
    expect(samePort.error).toMatch(/same as the HTTP port/);
    expect(selectedServers(samePort)).toEqual([]);

    expect(resolveTlsListen({ BEACON_SSL: 'maybe' }).error).toMatch(/true or false/);
  });
});

describe('certificate files', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('reads a PEM pair and rejects missing, empty, and non-PEM files', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'beacon-tls-'));
    dirs.push(dir);
    const { cert, key } = writeCert(dir);
    const opened = readTlsIdentity(cert, key);
    expect(opened.error).toBeNull();
    expect(opened.identity.cert.length).toBeGreaterThan(0);
    expect(opened.identity.key.length).toBeGreaterThan(0);

    const missing = readTlsIdentity(path.join(dir, 'no-such.pem'), key);
    expect(missing.error).toMatch(/missing/);
    expect(missing.error).toMatch(/will not fall back to plain HTTP/);
    expect(missing.identity).toBeNull();

    const empty = path.join(dir, 'empty.pem');
    writeFileSync(empty, '');
    expect(readTlsIdentity(empty, key).error).toMatch(/empty/);

    const text = path.join(dir, 'notes.txt');
    writeFileSync(text, 'not a certificate');
    expect(readTlsIdentity(text, key).error).toMatch(/not a PEM certificate/);
    expect(readTlsIdentity(cert, text).error).toMatch(/not a PEM private key/);
  });

  it('refuses a /ssl path that resolves outside /ssl', () => {
    const escaped = readTlsIdentity('/ssl/../../etc/hostname', '/ssl/../../etc/hostname');
    expect(escaped.error).toMatch(/escapes \/ssl/);
    expect(escaped.identity).toBeNull();
  });

  it('reports a directory as unreadable for TLS', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'beacon-tls-dir-'));
    dirs.push(dir);
    expect(readTlsIdentity(dir, dir).error).toMatch(/directory/);
  });
});

describe('server selection', () => {
  const servers: Array<http.Server | https.Server> = [];

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => close(server)));
  });

  it('serves the same handler and upgrade handler on HTTP and HTTPS', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'beacon-tls-listen-'));
    const { cert, key } = writeCert(dir);
    const upgrades: Array<{ url: string | undefined; encrypted: boolean }> = [];
    const opened = openListeners({
      BEACON_SSL_CERT: cert,
      BEACON_SSL_KEY: key,
    }, (req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(req.url === '/health' ? 'ok' : 'no');
    }, (req, socket) => {
      upgrades.push({ url: req.url, encrypted: Boolean(socket.encrypted) });
      socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
      socket.end();
    });
    expect(opened.error).toBeNull();
    expect(opened.httpsServer).not.toBeNull();
    expect(opened.httpServer.listenerCount('upgrade')).toBe(1);
    expect(opened.httpsServer.listenerCount('upgrade')).toBe(1);
    servers.push(opened.httpServer, opened.httpsServer);

    const httpPort = await listen(opened.httpServer);
    const httpsPort = await listen(opened.httpsServer);
    expect(await textRequest('http', httpPort, '/health')).toEqual({ status: 200, body: 'ok' });
    expect(await textRequest('https', httpsPort, '/health')).toEqual({ status: 200, body: 'ok' });
    await expect(textRequest('https', httpPort, '/health')).rejects.toThrow();
    expect(await upgradeRequest('http', httpPort)).toBe(101);
    expect(await upgradeRequest('https', httpsPort)).toBe(101);
    expect(upgrades).toEqual([
      { url: '/socket', encrypted: false },
      { url: '/socket', encrypted: true },
    ]);
    rmSync(dir, { recursive: true, force: true });
  });

  it('does not open a listener when the certificate file is missing', () => {
    const opened = openListeners({
      BEACON_SSL: 'true',
      BEACON_SSL_CERT: '/tmp/beacon-missing-fullchain.pem',
      BEACON_SSL_KEY: '/tmp/beacon-missing-privkey.pem',
    }, () => {}, () => {});
    expect(opened.httpServer).toBeNull();
    expect(opened.httpsServer).toBeNull();
    expect(opened.error).toMatch(/missing/);
    expect(opened.error).toMatch(/\/tmp\/beacon-missing-fullchain\.pem/);
    expect(opened.plan.https).toBe(true);
  });
});

describe('server.cjs TLS startup', () => {
  const children: ChildProcess[] = [];
  const dirs: string[] = [];

  afterEach(async () => {
    for (const child of children.splice(0)) {
      if (child.exitCode === null && !child.killed) child.kill('SIGKILL');
    }
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function spawnServer(env: Record<string, string>): Promise<{ logs: { text: string }; child: ChildProcess; exited: Promise<number | null> }> {
    const dir = await mkdtemp(path.join(tmpdir(), 'beacon-tls-server-'));
    dirs.push(dir);
    const dataDir = path.join(dir, 'data');
    await mkdir(dataDir, { recursive: true });
    await cp(path.join(root, 'server.cjs'), path.join(dir, 'server.cjs'));
    await cp(path.join(root, 'lib'), path.join(dir, 'lib'), { recursive: true });
    const child = spawn(process.execPath, ['server.cjs'], {
      cwd: dir,
      env: {
        ...process.env,
        SUPERVISOR_TOKEN: '',
        HA_URL: 'http://127.0.0.1:9',
        HA_TOKEN: 'token-for-tests',
        BEACON_DATA: dataDir,
        BEACON_DIST: path.join(dir, 'dist'),
        BEACON_DISABLE_JOBS: '1',
        BEACON_PORT: '0',
        NODE_PATH: path.join(root, 'node_modules'),
        ...env,
      },
    });
    children.push(child);
    const logs = { text: '' };
    child.stdout.on('data', (chunk) => { logs.text += chunk.toString(); });
    child.stderr.on('data', (chunk) => { logs.text += chunk.toString(); });
    const exited = new Promise<number | null>((resolve) => child.on('exit', resolve));
    return { logs, child, exited };
  }

  function waitFor(logs: { text: string }, pattern: RegExp): Promise<RegExpMatchArray> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${pattern}\n${logs.text}`)), 8000);
      const check = () => {
        const match = pattern.exec(logs.text);
        if (match) {
          clearTimeout(timer);
          resolve(match);
        }
      };
      const child = children[children.length - 1];
      child.stdout.on('data', check);
      child.stderr.on('data', check);
      check();
    });
  }

  it('exits non-zero when ssl is on and the certificate is missing', async () => {
    const { logs, exited } = await spawnServer({
      BEACON_SSL: 'true',
      BEACON_SSL_CERT: '/tmp/beacon-not-there-fullchain.pem',
      BEACON_SSL_KEY: '/tmp/beacon-not-there-privkey.pem',
    });
    expect(await exited).not.toBe(0);
    expect(logs.text).toMatch(/beacon-not-there-fullchain\.pem/);
    expect(logs.text).toMatch(/will not fall back to plain HTTP/);
    expect(logs.text).not.toMatch(/Beacon server listening/);
  });

  it('serves HTTPS on its own port and leaves the HTTP port in plaintext', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'beacon-tls-pem-'));
    dirs.push(dir);
    const { cert, key } = writeCert(dir);
    const { logs } = await spawnServer({
      BEACON_SSL_CERT: cert,
      BEACON_SSL_KEY: key,
      BEACON_SSL_PORT: '0',
    });
    const httpPort = Number((await waitFor(logs, /Beacon server listening on port (\d+)/))[1]);
    const httpsPort = Number((await waitFor(logs, /Beacon HTTPS server listening on port (\d+)/))[1]);
    // server.cjs prints this on the next console.log, so it can arrive after the listen line.
    await waitFor(logs, /ingress keeps working/);
    expect(httpPort).not.toBe(httpsPort);

    expect(await textRequest('http', httpPort, '/health')).toMatchObject({ status: 200 });
    expect(await textRequest('https', httpsPort, '/health')).toMatchObject({ status: 200 });
    await expect(textRequest('https', httpPort, '/health')).rejects.toThrow();

    const upgrade = await new Promise<number>((resolve, reject) => {
      const req = https.request({
        hostname: '127.0.0.1',
        port: httpsPort,
        path: '/beacon-ws/ha',
        rejectUnauthorized: false,
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        },
      });
      req.on('upgrade', (res, socket) => {
        socket.end();
        resolve(res.statusCode || 101);
      });
      req.on('response', (res) => {
        res.resume();
        resolve(res.statusCode || 0);
      });
      req.on('error', reject);
      req.end();
    });
    expect(upgrade).toBe(401);
  });
});

describe('run.sh ssl options', () => {
  const children: ChildProcess[] = [];
  const dirs: string[] = [];

  afterEach(async () => {
    for (const child of children.splice(0)) {
      if (child.exitCode === null && !child.killed) child.kill('SIGKILL');
    }
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function appDir(): Promise<{ dir: string; marker: string }> {
    const dir = await mkdtemp(path.join(tmpdir(), 'beacon-tls-run-'));
    dirs.push(dir);
    await mkdir(path.join(dir, 'dist'), { recursive: true });
    await mkdir(path.join(dir, 'lib'), { recursive: true });
    await writeFile(path.join(dir, 'dist', 'index.html'), '<html><head></head><body></body></html>');
    await cp(path.join(root, 'lib', 'runtime-config.cjs'), path.join(dir, 'lib', 'runtime-config.cjs'));
    await cp(path.join(root, 'lib', 'tls-listen.cjs'), path.join(dir, 'lib', 'tls-listen.cjs'));
    const marker = path.join(dir, 'ssl-env.json');
    await writeFile(path.join(dir, 'server.cjs'), `
      const fs = require('fs');
      fs.writeFileSync(process.env.BEACON_SSL_MARKER, JSON.stringify({
        ssl: process.env.BEACON_SSL || '',
        cert: process.env.BEACON_SSL_CERT || '',
        key: process.env.BEACON_SSL_KEY || '',
      }));
      process.exit(0);
    `);
    return { dir, marker };
  }

  function run(script: string, env: Record<string, string>, dir: string) {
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
    const exited = new Promise<number | null>((resolve) => child.on('exit', resolve));
    return { exited, output: () => output };
  }

  it('exports /ssl paths from the add-on options and passes standalone paths through', async () => {
    const addon = await appDir();
    const addonRun = run('scripts/mcp-run-addon.sh', {
      MOCK_SSL: 'true',
      MOCK_CERTFILE: 'fullchain.pem',
      MOCK_KEYFILE: 'privkey.pem',
      BEACON_SSL_MARKER: addon.marker,
      BEACON_RUN_SH: path.join(root, 'run.sh'),
    }, addon.dir);
    expect(await addonRun.exited).toBe(0);
    expect(addonRun.output()).toContain('HTTPS is on (/ssl/fullchain.pem)');
    expect(addonRun.output()).toContain('Port 3000 stays plain HTTP');
    expect(JSON.parse(await readFile(addon.marker, 'utf8'))).toEqual({
      ssl: 'true',
      cert: '/ssl/fullchain.pem',
      key: '/ssl/privkey.pem',
    });

    const off = await appDir();
    const offRun = run('scripts/mcp-run-addon.sh', {
      MOCK_SSL: 'false',
      BEACON_SSL_MARKER: off.marker,
      BEACON_RUN_SH: path.join(root, 'run.sh'),
    }, off.dir);
    expect(await offRun.exited).toBe(0);
    expect(offRun.output()).not.toContain('HTTPS is on');
    expect(JSON.parse(await readFile(off.marker, 'utf8'))).toEqual({
      ssl: 'false',
      cert: '',
      key: '',
    });

    const standalone = await appDir();
    const standaloneRun = run('run.sh', {
      BEACON_SSL: '',
      BEACON_SSL_CERT: '/certs/fullchain.pem',
      BEACON_SSL_KEY: '/certs/privkey.pem',
      BEACON_SSL_MARKER: standalone.marker,
    }, standalone.dir);
    expect(await standaloneRun.exited).toBe(0);
    expect(JSON.parse(await readFile(standalone.marker, 'utf8'))).toEqual({
      ssl: '',
      cert: '/certs/fullchain.pem',
      key: '/certs/privkey.pem',
    });
  });

  it('exits non-zero when the add-on certificate name escapes /ssl', async () => {
    const dir = await appDir();
    const result = run('scripts/mcp-run-addon.sh', {
      MOCK_SSL: 'true',
      MOCK_CERTFILE: '../fullchain.pem',
      MOCK_KEYFILE: 'privkey.pem',
      BEACON_SSL_MARKER: dir.marker,
      BEACON_RUN_SH: path.join(root, 'run.sh'),
    }, dir.dir);
    expect(await result.exited).not.toBe(0);
    expect(result.output()).toMatch(/not allowed/);
    await expect(readFile(dir.marker, 'utf8')).rejects.toThrow();
  });
});
