'use strict';

/**
 * Isolated worker for MCP Code Mode execution.
 *
 * Runs with env: {} (no host secrets). User code executes inside node:vm with
 * codeGeneration disabled and NO host-realm objects injected. beacon.* calls
 * are stubbed inside the VM and bridged to the parent via JSON messages only.
 */

const { parentPort } = require('worker_threads');
const vm = require('vm');

const MAX_LOG_LINES = 200;

/** Method paths mirrored by createBeaconSdk in mcp-code-mode.cjs */
const SDK_METHODS = [
  ['lists', 'addItem'],
  ['lists', 'getItems'],
  ['lists', 'checkItem'],
  ['lists', 'uncheckItem'],
  ['calendar', 'get'],
  ['calendar', 'createEvent'],
  ['media', 'listPlayers'],
  ['media', 'control'],
  ['weather', 'get'],
  ['chores', 'manage'],
  ['chores', 'create'],
  ['chores', 'update'],
  ['chores', 'delete'],
  ['chores', 'list'],
  ['chores', 'getBalances'],
  ['chores', 'processPayout'],
  ['family', 'listMembers'],
  ['meals', 'getPlan'],
  ['meals', 'setPlan'],
  ['settings', 'get'],
  ['settings', 'update'],
  ['devices', 'list'],
];

function wrapUserCode(code) {
  const source = String(code || '');
  const trimmed = source.trim();
  if (!trimmed) {
    throw new Error('execute requires non-empty code');
  }
  if (/^(async\s+)?(\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(trimmed)
    || /^(async\s+)?function\b/.test(trimmed)) {
    return `(async () => {\nconst __fn = (${trimmed});\nreturn await __fn();\n})()`;
  }
  return `(async () => {\n${source}\n})()`;
}

function capOutput(value, maxBytes) {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    text = JSON.stringify({ error: 'Result could not be serialized to JSON' });
  }
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes <= maxBytes) {
    return { value: JSON.parse(text), truncated: false, bytes };
  }
  const slice = text.slice(0, Math.max(0, maxBytes - 80));
  return {
    value: {
      truncated: true,
      bytes,
      maxBytes,
      preview: slice,
    },
    truncated: true,
    bytes,
  };
}

function buildBootstrapSource() {
  const methodLiterals = SDK_METHODS.map(
    ([domain, name]) => `["${domain}","${name}"]`,
  ).join(',');

  // Entire beacon surface is constructed inside the VM realm so method
  // functions are context-realm (their .constructor respects codeGeneration).
  return `
(function () {
  'use strict';
  var __pending = Object.create(null);
  var __queue = [];
  var __seq = 0;
  var __logLines = [];
  var __maxLogs = ${MAX_LOG_LINES};

  function __pushLog() {
    if (__logLines.length >= __maxLogs) return;
    var parts = [];
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (typeof v === 'string') parts.push(v);
      else {
        try { parts.push(JSON.stringify(v)); }
        catch (e) { parts.push(String(v)); }
      }
    }
    __logLines.push(parts.join(' '));
  }

  globalThis.__beaconDrain = function () {
    var batch = __queue.slice();
    __queue.length = 0;
    return batch;
  };

  globalThis.__beaconSettle = function (id, ok, payloadJson) {
    var entry = __pending[id];
    if (!entry) return;
    delete __pending[id];
    var payload;
    try { payload = JSON.parse(payloadJson); }
    catch (e) {
      entry.reject(new Error('Invalid RPC payload'));
      return;
    }
    if (ok) entry.resolve(payload);
    else entry.reject(new Error(typeof payload === 'string' ? payload : 'RPC failed'));
  };

  globalThis.__beaconLogs = function () {
    return __logLines.slice();
  };

  function rpc(method, args) {
    return new Promise(function (resolve, reject) {
      var id = ++__seq;
      __pending[id] = { resolve: resolve, reject: reject };
      __queue.push({
        id: id,
        method: method,
        argsJson: JSON.stringify(Array.prototype.slice.call(args)),
      });
    });
  }

  var beacon = {};
  var methods = [${methodLiterals}];
  for (var i = 0; i < methods.length; i++) {
    (function (domain, name) {
      if (!beacon[domain]) beacon[domain] = {};
      beacon[domain][name] = function () {
        return rpc(domain + '.' + name, arguments);
      };
    })(methods[i][0], methods[i][1]);
  }
  var domains = Object.keys(beacon);
  for (var d = 0; d < domains.length; d++) {
    Object.freeze(beacon[domains[d]]);
  }
  Object.freeze(beacon);

  globalThis.beacon = beacon;
  globalThis.console = Object.freeze({
    log: __pushLog,
    info: __pushLog,
    warn: __pushLog,
    error: __pushLog,
    debug: __pushLog,
  });
})();
`;
}

/**
 * Pump VM-queued RPC requests to the parent and settle promises in-context.
 */
async function pumpRpc(sandbox) {
  const batch = sandbox.__beaconDrain();
  if (!Array.isArray(batch) || batch.length === 0) return false;

  for (const req of batch) {
    const id = req.id;
    let args;
    try {
      args = JSON.parse(req.argsJson);
    } catch {
      sandbox.__settleId = id;
      sandbox.__settleOk = false;
      sandbox.__settleJson = JSON.stringify('Invalid RPC arguments');
      vm.runInContext(
        '__beaconSettle(__settleId, __settleOk, __settleJson);',
        sandbox,
      );
      continue;
    }

    const response = await new Promise((resolve) => {
      const onMessage = (msg) => {
        if (!msg || msg.type !== 'rpc-result' || msg.id !== id) return;
        parentPort.off('message', onMessage);
        resolve(msg);
      };
      parentPort.on('message', onMessage);
      parentPort.postMessage({
        type: 'rpc',
        id,
        method: String(req.method),
        args: Array.isArray(args) ? args : [],
      });
    });

    // Pass results as a JSON string so JSON.parse inside the VM builds
    // context-realm objects (never assign host objects into the sandbox).
    sandbox.__settleId = id;
    sandbox.__settleOk = Boolean(response.ok);
    sandbox.__settleJson = JSON.stringify(
      response.ok ? response.result : (response.error || 'RPC failed'),
    );
    vm.runInContext(
      '__beaconSettle(__settleId, __settleOk, __settleJson);',
      sandbox,
    );
  }
  return true;
}

async function runUserCode(code, maxOutputBytes, timeoutMs) {
  // Null-prototype context: a plain `{}` keeps host-realm globalThis.constructor,
  // so `this.constructor.constructor('return process')()` escapes to host Function.
  // Do NOT seed host-realm Object/Array/Function/Promise — that is the escape.
  const sandbox = Object.create(null);
  vm.createContext(sandbox, {
    name: 'beacon-mcp-code-mode',
    codeGeneration: { strings: false, wasm: false },
  });

  // Defense in depth: pin globalThis.constructor to the context-realm Object so
  // any residual host constructor identity cannot be reached via `this`.
  vm.runInContext(
    `Object.defineProperty(globalThis, 'constructor', {
      value: Object,
      writable: false,
      enumerable: false,
      configurable: false,
    });`,
    sandbox,
    { filename: 'mcp-code-mode-lock-ctor.js' },
  );

  vm.runInContext(buildBootstrapSource(), sandbox, {
    filename: 'mcp-code-mode-bootstrap.js',
  });

  let wrapped;
  try {
    wrapped = wrapUserCode(code);
  } catch (err) {
    return { result: null, logs: [], error: err.message };
  }

  let script;
  try {
    script = new vm.Script(wrapped, { filename: 'mcp-execute.js' });
  } catch (err) {
    return { result: null, logs: [], error: `Syntax error: ${err.message}` };
  }

  const syncTimeoutMs = Math.max(
    50,
    Math.min(Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 8_000, 1_000),
  );

  let runResult;
  try {
    // Sync timeout is a soft bound; parent also worker.terminate()s.
    runResult = script.runInContext(sandbox, {
      timeout: syncTimeoutMs,
      displayErrors: true,
      breakOnSigint: true,
    });
  } catch (err) {
    const logs = sandbox.__beaconLogs ? sandbox.__beaconLogs() : [];
    const message = err && err.message ? err.message : String(err);
    // Normalize vm Script timeout errors to match parent terminate messaging.
    if (/Script execution timed out/i.test(message)) {
      return {
        result: null,
        logs,
        error: `Code execution timed out after ${timeoutMs || syncTimeoutMs}ms`,
      };
    }
    return { result: null, logs, error: message };
  }

  const resultPromise = Promise.resolve(runResult);
  let settled = false;
  let outcome;
  resultPromise.then(
    (value) => { settled = true; outcome = { ok: true, value }; },
    (err) => { settled = true; outcome = { ok: false, err }; },
  );

  // Drive microtasks + RPC until the async user code finishes.
  while (!settled) {
    const hadRpc = await pumpRpc(sandbox);
    if (!settled) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (!hadRpc && !settled) {
      // Still waiting on timers / promises inside the VM.
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  // Drain any late RPC queued in the same turn as settlement (rare).
  while (await pumpRpc(sandbox)) {
    /* flush */
  }

  const logs = sandbox.__beaconLogs ? sandbox.__beaconLogs() : [];

  if (!outcome.ok) {
    const err = outcome.err;
    return {
      result: null,
      logs,
      error: err && err.message ? err.message : String(err),
    };
  }

  const capped = capOutput(outcome.value, maxOutputBytes);
  return {
    result: capped.value,
    logs,
    ...(capped.truncated ? { truncated: true } : {}),
  };
}

parentPort.on('message', async (msg) => {
  if (!msg || msg.type !== 'run') return;
  try {
    const maxOutputBytes = Number.isFinite(msg.maxOutputBytes) && msg.maxOutputBytes > 0
      ? msg.maxOutputBytes
      : 256 * 1024;
    const timeoutMs = Number.isFinite(msg.timeoutMs) && msg.timeoutMs > 0
      ? msg.timeoutMs
      : 8_000;
    const payload = await runUserCode(msg.code, maxOutputBytes, timeoutMs);
    parentPort.postMessage({ type: 'done', payload });
  } catch (err) {
    parentPort.postMessage({
      type: 'done',
      payload: {
        result: null,
        logs: [],
        error: err && err.message ? err.message : String(err),
      },
    });
  }
});
