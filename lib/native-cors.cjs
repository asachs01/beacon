'use strict';

/**
 * Cross-origin access for the Capacitor shell.
 *
 * The native WebView is a different origin from the Beacon add-on, so the
 * browser will not let it read /beacon-auth/pair or /api responses unless
 * Beacon opts in. Only these two origins are allowed. There is no wildcard
 * and no prefix match: https://localhost.evil.com is not https://localhost.
 *
 * Android (server.androidScheme https) is https://localhost.
 * iOS Capacitor is capacitor://localhost. iOS pairing is parked; allowing
 * the origin does not change the iOS build.
 */

const NATIVE_APP_ORIGINS = new Set([
  'https://localhost',
  'capacitor://localhost',
]);

function nativeAppOrigin(origin) {
  if (typeof origin !== 'string') return null;
  return NATIVE_APP_ORIGINS.has(origin) ? origin : null;
}

function nativeCorsHeaders(origin) {
  const allowed = nativeAppOrigin(origin);
  if (!allowed) return null;
  return {
    'Access-Control-Allow-Origin': allowed,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '600',
  };
}

/**
 * Inject the native CORS headers into later writeHead calls so proxied /api
 * responses and JSON errors (including pairing_required) are readable.
 * Upstream Access-Control-Allow-Origin is dropped so Home Assistant cannot
 * replace the allowlist with its own or with *.
 */
function installNativeCors(req, res) {
  const extra = nativeCorsHeaders(req && req.headers && req.headers.origin);
  if (!extra) return false;
  const writeHead = res.writeHead;
  res.writeHead = function patchedWriteHead(statusCode, statusMessage, headers) {
    let message;
    let hdrs;
    if (typeof statusMessage === 'string') {
      message = statusMessage;
      hdrs = headers && typeof headers === 'object' && !Array.isArray(headers) ? { ...headers } : {};
    } else if (statusMessage && typeof statusMessage === 'object' && !Array.isArray(statusMessage)) {
      hdrs = { ...statusMessage };
    } else {
      hdrs = {};
    }
    for (const key of Object.keys(hdrs)) {
      if (key.toLowerCase().startsWith('access-control-')) delete hdrs[key];
    }
    Object.assign(hdrs, extra);
    if (message !== undefined) return writeHead.call(this, statusCode, message, hdrs);
    return writeHead.call(this, statusCode, hdrs);
  };
  return true;
}

module.exports = {
  NATIVE_APP_ORIGINS,
  nativeAppOrigin,
  nativeCorsHeaders,
  installNativeCors,
};
