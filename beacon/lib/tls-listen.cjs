'use strict';

/**
 * HTTP and HTTPS listeners for the Beacon server.
 *
 * Home Assistant ingress always opens plain HTTP to ingress_port. Supervisor
 * builds that URL in supervisor/api/ingress.py as
 * `http://{app.ip_address}:{app.ingress_port}/{path}` and uses it for both
 * ordinary requests and websocket upgrades. There is no add-on setting that
 * switches the connection to HTTPS. Serving TLS on port 3000 would make the
 * sidebar panel fail the handshake.
 *
 * Port 3000 therefore stays HTTP whether or not TLS is enabled. When TLS is
 * on, a second listener serves HTTPS on 3443 (BEACON_SSL_PORT). The add-on
 * publishes that port as 3443/tcp. The container health check also uses
 * HTTP on port 3000.
 *
 * Add-on options ssl, certfile, and keyfile are mapped by run.sh through
 * tlsEnvFromAddonOptions onto BEACON_SSL, BEACON_SSL_CERT, and BEACON_SSL_KEY.
 * Standalone Docker sets BEACON_SSL_CERT and BEACON_SSL_KEY to PEM paths.
 * A requested TLS listener whose files are missing, unreadable, or not PEM
 * is an error. Callers must exit. They must not keep the HTTP listener as a
 * silent fallback.
 */

const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

const HTTP_PORT = 3000;
const HTTPS_PORT = 3443;
const SSL_ROOT = '/ssl';

const NO_FALLBACK = 'Beacon will not fall back to plain HTTP.';

function fail(error, extra = {}) {
  return {
    error,
    https: true,
    httpPort: extra.httpPort ?? HTTP_PORT,
    httpsPort: extra.httpsPort ?? HTTPS_PORT,
    certPath: extra.certPath || '',
    keyPath: extra.keyPath || '',
  };
}

function parseFlag(value) {
  if (value === undefined || value === null) return { set: false, enabled: false };
  const text = String(value).trim().toLowerCase();
  if (text === '') return { set: false, enabled: false };
  if (text === 'true' || text === '1' || text === 'yes' || text === 'on') {
    return { set: true, enabled: true };
  }
  if (text === 'false' || text === '0' || text === 'no' || text === 'off') {
    return { set: true, enabled: false };
  }
  return { set: true, enabled: false, invalid: true };
}

function parsePort(raw, fallback, label) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { port: fallback };
  const n = Number(String(raw).trim());
  if (!Number.isInteger(n) || n < 0 || n > 65535) {
    return { error: `[beacon] ${label} must be a TCP port from 0 to 65535. ${NO_FALLBACK}` };
  }
  return { port: n };
}

/**
 * Add-on options → the environment server.cjs reads.
 * certfile and keyfile are names inside /ssl, not absolute paths.
 * @param {{ ssl?: unknown, certfile?: unknown, keyfile?: unknown }} options
 */
function tlsEnvFromAddonOptions(options = {}) {
  const ssl = options.ssl === true || String(options.ssl ?? '').trim().toLowerCase() === 'true';
  if (!ssl) {
    return { error: null, BEACON_SSL: 'false', BEACON_SSL_CERT: '', BEACON_SSL_KEY: '' };
  }
  const cert = sslRelativeName(options.certfile, 'fullchain.pem', 'certfile');
  if (cert.error) {
    return { error: cert.error, BEACON_SSL: 'true', BEACON_SSL_CERT: '', BEACON_SSL_KEY: '' };
  }
  const key = sslRelativeName(options.keyfile, 'privkey.pem', 'keyfile');
  if (key.error) {
    return { error: key.error, BEACON_SSL: 'true', BEACON_SSL_CERT: '', BEACON_SSL_KEY: '' };
  }
  return {
    error: null,
    BEACON_SSL: 'true',
    BEACON_SSL_CERT: `${SSL_ROOT}/${cert.name}`,
    BEACON_SSL_KEY: `${SSL_ROOT}/${key.name}`,
  };
}

function sslRelativeName(value, fallback, label) {
  const raw = String(value ?? '').trim();
  const name = raw || fallback;
  const parts = name.split('/');
  const safe = !name.startsWith('/')
    && parts.every((part) => part.length > 0 && part !== '.' && part !== '..')
    && /^[A-Za-z0-9._/-]+$/.test(name);
  if (!safe) {
    return {
      error: `[beacon] Add-on option ${label} must be a file name inside /ssl (for example ${fallback}). "${name}" is not allowed. Beacon will not start.`,
    };
  }
  return { name };
}

/**
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} env
 */
function resolveTlsListen(env = {}) {
  const flag = parseFlag(env.BEACON_SSL);
  if (flag.invalid) {
    return fail(`[beacon] BEACON_SSL must be true or false. ${NO_FALLBACK}`);
  }
  const certPath = String(env.BEACON_SSL_CERT || '').trim();
  const keyPath = String(env.BEACON_SSL_KEY || '').trim();
  const httpsOn = flag.set ? flag.enabled : Boolean(certPath || keyPath);
  const httpPort = parsePort(env.BEACON_PORT, HTTP_PORT, 'BEACON_PORT');
  if (httpPort.error) return fail(httpPort.error);
  const httpsPort = parsePort(env.BEACON_SSL_PORT, HTTPS_PORT, 'BEACON_SSL_PORT');
  if (httpsPort.error) return fail(httpsPort.error);

  if (!httpsOn) {
    return {
      error: null,
      https: false,
      httpPort: httpPort.port,
      httpsPort: null,
      certPath: '',
      keyPath: '',
    };
  }
  if (!certPath || !keyPath) {
    return fail(
      `[beacon] HTTPS is enabled but BEACON_SSL_CERT and BEACON_SSL_KEY must both be set. ${NO_FALLBACK}`,
      { httpPort: httpPort.port, httpsPort: httpsPort.port, certPath, keyPath },
    );
  }
  if (httpPort.port === httpsPort.port && httpPort.port !== 0) {
    return fail(
      `[beacon] HTTPS port ${httpsPort.port} is the same as the HTTP port. Home Assistant ingress needs plain HTTP on its own port, so TLS listens on a different port (${HTTPS_PORT} by default). ${NO_FALLBACK}`,
      { httpPort: httpPort.port, httpsPort: httpsPort.port, certPath, keyPath },
    );
  }
  return {
    error: null,
    https: true,
    httpPort: httpPort.port,
    httpsPort: httpsPort.port,
    certPath,
    keyPath,
  };
}

function selectedServers(plan) {
  if (!plan || plan.error) return [];
  const servers = [{ protocol: 'http', port: plan.httpPort }];
  if (plan.https) servers.push({ protocol: 'https', port: plan.httpsPort });
  return servers;
}

function isInsideSslMount(resolvedPath) {
  const rel = path.relative(SSL_ROOT, resolvedPath);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function requestedUnderSsl(filePath) {
  return filePath === SSL_ROOT || filePath.startsWith(`${SSL_ROOT}/`);
}

function describeReadError(label, filePath, err) {
  const code = err && err.code;
  let why = `could not be read (${code || (err && err.message) || 'unknown error'})`;
  if (code === 'ENOENT') why = 'is missing';
  else if (code === 'EACCES' || code === 'EPERM') why = 'is not readable';
  else if (code === 'EISDIR') why = 'is a directory';
  return `[beacon] HTTPS is enabled but the ${label} file ${filePath} ${why}. ${NO_FALLBACK}`;
}

function readTlsIdentity(certPath, keyPath) {
  const cert = readPem(certPath, 'certificate', /-----BEGIN CERTIFICATE-----/);
  if (cert.error) return { error: cert.error, identity: null };
  const key = readPem(keyPath, 'private key', /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/);
  if (key.error) return { error: key.error, identity: null };
  return { error: null, identity: { cert: cert.pem, key: key.pem } };
}

function readPem(filePath, label, header) {
  const trimmed = String(filePath || '').trim();
  if (!trimmed) {
    return { error: `[beacon] HTTPS is enabled but the ${label} path is empty. ${NO_FALLBACK}` };
  }
  const lexical = path.resolve(trimmed);
  if (requestedUnderSsl(trimmed) && !isInsideSslMount(lexical)) {
    return {
      error: `[beacon] HTTPS is enabled but the ${label} path ${trimmed} escapes /ssl. ${NO_FALLBACK}`,
    };
  }
  let real;
  try {
    real = fs.realpathSync(lexical);
  } catch (err) {
    return { error: describeReadError(label, trimmed, err) };
  }
  if (requestedUnderSsl(trimmed) && !isInsideSslMount(real)) {
    return {
      error: `[beacon] HTTPS is enabled but the ${label} file ${trimmed} resolves outside /ssl (${real}). ${NO_FALLBACK}`,
    };
  }
  let pem;
  try {
    pem = fs.readFileSync(real);
  } catch (err) {
    return { error: describeReadError(label, trimmed, err) };
  }
  if (!pem.length) {
    return { error: `[beacon] HTTPS is enabled but the ${label} file ${trimmed} is empty. ${NO_FALLBACK}` };
  }
  const text = pem.toString('utf8');
  if (label === 'private key' && text.includes('-----BEGIN ENCRYPTED PRIVATE KEY-----')) {
    return {
      error: `[beacon] HTTPS is enabled but the private key file ${trimmed} is encrypted. Use the unencrypted key from Home Assistant's /ssl directory (usually privkey.pem). ${NO_FALLBACK}`,
    };
  }
  if (!header.test(text)) {
    return {
      error: `[beacon] HTTPS is enabled but the ${label} file ${trimmed} is not a PEM ${label}. ${NO_FALLBACK}`,
    };
  }
  return { pem };
}

/**
 * Build the HTTP server and, when the plan says so, the HTTPS server.
 * Both use the same request handler and the same upgrade handler.
 * On error, neither server is returned, so a failed TLS setup cannot be
 * mistaken for an HTTP-only start.
 */
function createRequestServers(handleRequest, handleUpgrade, plan, identity) {
  if (!plan || plan.error) {
    return {
      error: (plan && plan.error) || `[beacon] TLS listen plan is missing. ${NO_FALLBACK}`,
      httpServer: null,
      httpsServer: null,
    };
  }
  if (plan.https && (!identity || !identity.cert || !identity.key)) {
    return {
      error: `[beacon] HTTPS is enabled but the certificate or private key was not loaded. ${NO_FALLBACK}`,
      httpServer: null,
      httpsServer: null,
    };
  }
  const httpServer = http.createServer(handleRequest);
  httpServer.on('upgrade', handleUpgrade);
  let httpsServer = null;
  if (plan.https) {
    httpsServer = https.createServer({ cert: identity.cert, key: identity.key }, handleRequest);
    httpsServer.on('upgrade', handleUpgrade);
  }
  return { error: null, httpServer, httpsServer };
}

function openListeners(env, handleRequest, handleUpgrade) {
  const plan = resolveTlsListen(env);
  if (plan.error) {
    return { error: plan.error, plan, httpServer: null, httpsServer: null };
  }
  if (!plan.https) {
    const created = createRequestServers(handleRequest, handleUpgrade, plan, null);
    return { ...created, plan };
  }
  const opened = readTlsIdentity(plan.certPath, plan.keyPath);
  if (opened.error) {
    return { error: opened.error, plan, httpServer: null, httpsServer: null };
  }
  const created = createRequestServers(handleRequest, handleUpgrade, plan, opened.identity);
  return { ...created, plan };
}

module.exports = {
  HTTP_PORT,
  HTTPS_PORT,
  SSL_ROOT,
  tlsEnvFromAddonOptions,
  resolveTlsListen,
  selectedServers,
  readTlsIdentity,
  createRequestServers,
  openListeners,
};
