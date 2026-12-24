'use strict';

/**
 * Beacon MCP Code Mode — search + execute against a typed `beacon.*` SDK.
 *
 * Classic MCP keeps one tool per operation. Code Mode exposes two tools so an
 * agent can discover the SDK with `search` and chain calls in one `execute`.
 * Generated code runs in a worker_threads Worker (env: {}, memory capped) with
 * an inner node:vm context that receives no host-realm builtins or functions.
 * beacon.* calls bridge back to this process via JSON MessagePort RPC only.
 * Timeouts call worker.terminate() so runaway sync/async loops are killed.
 * Host credentials never enter the worker; only parent-side SDK handlers reach
 * Home Assistant or Beacon data files.
 */

const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { createSessionStore } = require('./device-sessions.cjs');

const DEFAULT_EXECUTE_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_OUTPUT_BYTES = 256 * 1024;
const WORKER_MAX_OLD_GENERATION_MB = 64;
const WORKER_MAX_YOUNG_GENERATION_MB = 16;
const MAX_LOG_LINES = 200;
const WORKER_PATH = path.join(__dirname, 'mcp-code-mode-worker.cjs');
const SETTINGS_FILE = 'beacon-settings.json';
const SENSITIVE_SETTING_KEYS = new Set([
  'guestPin',
  'ha_token',
  'haToken',
  'mcp_api_key',
  'mcpApiKey',
  'apiKey',
  'api_key',
  'password',
  'token',
  'secret',
]);

const DOMAINS = [
  'chores',
  'lists',
  'calendar',
  'meals',
  'family',
  'weather',
  'media',
  'settings',
  'devices',
];

/** @typedef {{ domain: string, name: string, signature: string, description: string, parameters: object, example: string, tool?: string }} CatalogEntry */

/** @type {CatalogEntry[]} */
const SDK_CATALOG = [
  // ---- lists ----
  {
    domain: 'lists',
    name: 'beacon.lists.addItem',
    signature: 'addItem(listName: string, item: string): Promise<{ success, message }>',
    description: 'Add an item to a Home Assistant todo list.',
    parameters: {
      type: 'object',
      properties: {
        listName: { type: 'string', description: 'List name or todo.* entity_id' },
        item: { type: 'string', description: 'Item text to add' },
      },
      required: ['listName', 'item'],
    },
    example: 'await beacon.lists.addItem("grocery", "milk");',
    tool: 'beacon_add_list_item',
  },
  {
    domain: 'lists',
    name: 'beacon.lists.getItems',
    signature: 'getItems(listName: string): Promise<{ entity_id, items }>',
    description: 'Get all items from a grocery or todo list.',
    parameters: {
      type: 'object',
      properties: {
        listName: { type: 'string' },
      },
      required: ['listName'],
    },
    example: 'const { items } = await beacon.lists.getItems("grocery");',
    tool: 'beacon_get_list_items',
  },
  {
    domain: 'lists',
    name: 'beacon.lists.checkItem',
    signature: 'checkItem(listName: string, item: string): Promise<{ success, message }>',
    description: 'Mark a list item as completed.',
    parameters: {
      type: 'object',
      properties: {
        listName: { type: 'string' },
        item: { type: 'string' },
      },
      required: ['listName', 'item'],
    },
    example: 'await beacon.lists.checkItem("grocery", "milk");',
    tool: 'beacon_check_item',
  },
  {
    domain: 'lists',
    name: 'beacon.lists.uncheckItem',
    signature: 'uncheckItem(listName: string, item: string): Promise<{ success, message }>',
    description: 'Mark a list item as needs_action.',
    parameters: {
      type: 'object',
      properties: {
        listName: { type: 'string' },
        item: { type: 'string' },
      },
      required: ['listName', 'item'],
    },
    example: 'await beacon.lists.uncheckItem("grocery", "milk");',
    tool: 'beacon_uncheck_item',
  },

  // ---- calendar ----
  {
    domain: 'calendar',
    name: 'beacon.calendar.get',
    signature: 'get(daysAhead?: number): Promise<{ start, end, calendars }>',
    description: 'Get calendar events for today plus optional upcoming days.',
    parameters: {
      type: 'object',
      properties: {
        daysAhead: { type: 'number', description: 'Days ahead (default 0 = today only)' },
      },
    },
    example: 'const { calendars } = await beacon.calendar.get(2);',
    tool: 'beacon_get_calendar',
  },
  {
    domain: 'calendar',
    name: 'beacon.calendar.createEvent',
    signature: 'createEvent({ calendar, summary, start, end, all_day? }): Promise<{ success, message }>',
    description: 'Create a calendar event in Home Assistant.',
    parameters: {
      type: 'object',
      properties: {
        calendar: { type: 'string' },
        summary: { type: 'string' },
        start: { type: 'string' },
        end: { type: 'string' },
        all_day: { type: 'boolean' },
      },
      required: ['calendar', 'summary', 'start', 'end'],
    },
    example: 'await beacon.calendar.createEvent({ calendar: "family", summary: "Dentist", start: "2026-04-07T09:00:00", end: "2026-04-07T10:00:00" });',
    tool: 'beacon_create_event',
  },

  // ---- media ----
  {
    domain: 'media',
    name: 'beacon.media.listPlayers',
    signature: 'listPlayers(): Promise<{ players }>',
    description: 'List all media players and their current states.',
    parameters: { type: 'object', properties: {} },
    example: 'const { players } = await beacon.media.listPlayers();',
    tool: 'beacon_get_media_players',
  },
  {
    domain: 'media',
    name: 'beacon.media.control',
    signature: 'control(entityId: string, action: "play"|"pause"|"next"|"previous"|"volume", volumeLevel?: number): Promise<{ success, message }>',
    description: 'Control a media player.',
    parameters: {
      type: 'object',
      properties: {
        entityId: { type: 'string' },
        action: { type: 'string', enum: ['play', 'pause', 'next', 'previous', 'volume'] },
        volumeLevel: { type: 'number', description: '0.0–1.0 when action is volume' },
      },
      required: ['entityId', 'action'],
    },
    example: 'await beacon.media.control("media_player.kitchen", "volume", 0.4);',
    tool: 'beacon_media_control',
  },

  // ---- weather ----
  {
    domain: 'weather',
    name: 'beacon.weather.get',
    signature: 'get(entityId?: string): Promise<WeatherState>',
    description: 'Get current weather from a Home Assistant weather entity.',
    parameters: {
      type: 'object',
      properties: {
        entityId: { type: 'string', description: 'Default weather.home' },
      },
    },
    example: 'const weather = await beacon.weather.get();',
    tool: 'beacon_get_weather',
  },

  // ---- chores ----
  {
    domain: 'chores',
    name: 'beacon.chores.manage',
    signature: 'manage({ action, chore_name, member_name }): Promise<object>',
    description: 'Complete or uncomplete a chore for a family member.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['complete', 'uncomplete'] },
        chore_name: { type: 'string' },
        member_name: { type: 'string' },
      },
      required: ['action', 'chore_name', 'member_name'],
    },
    example: 'await beacon.chores.manage({ action: "complete", chore_name: "Make bed", member_name: "Lennon" });',
    tool: 'beacon_manage_chore',
  },
  {
    domain: 'chores',
    name: 'beacon.chores.create',
    signature: 'create({ name, assigned_to?, frequency?, days_of_week?, max_completions?, value_cents?, icon? }): Promise<object>',
    description: 'Create a new chore and optionally assign family members.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        assigned_to: { type: 'array', items: { type: 'string' } },
        frequency: { type: 'string', enum: ['daily', 'weekly', 'once'] },
        days_of_week: { type: 'array', items: { type: ['string', 'number'] } },
        max_completions: { type: 'number' },
        value_cents: { type: 'number' },
        icon: { type: 'string' },
      },
      required: ['name'],
    },
    example: 'await beacon.chores.create({ name: "Walk the dog", assigned_to: ["Elliott"], frequency: "daily", value_cents: 100 });',
    tool: 'beacon_create_chore',
  },
  {
    domain: 'chores',
    name: 'beacon.chores.update',
    signature: 'update({ chore_name, name?, assigned_to?, frequency?, days_of_week?, max_completions?, value_cents?, icon? }): Promise<object>',
    description: 'Update an existing chore by name or ID.',
    parameters: {
      type: 'object',
      properties: {
        chore_name: { type: 'string' },
        name: { type: 'string' },
        assigned_to: { type: 'array', items: { type: 'string' } },
        frequency: { type: 'string', enum: ['daily', 'weekly', 'once'] },
        days_of_week: { type: 'array', items: { type: ['string', 'number'] } },
        max_completions: { type: 'number' },
        value_cents: { type: 'number' },
        icon: { type: 'string' },
      },
      required: ['chore_name'],
    },
    example: 'await beacon.chores.update({ chore_name: "Walk the dog", value_cents: 150 });',
    tool: 'beacon_update_chore',
  },
  {
    domain: 'chores',
    name: 'beacon.chores.delete',
    signature: 'delete(choreName: string): Promise<object>',
    description: 'Delete a chore by name or ID and its completions.',
    parameters: {
      type: 'object',
      properties: {
        choreName: { type: 'string' },
      },
      required: ['choreName'],
    },
    example: 'await beacon.chores.delete("Walk the dog");',
    tool: 'beacon_delete_chore',
  },
  {
    domain: 'chores',
    name: 'beacon.chores.list',
    signature: 'list(): Promise<{ chores, member_balances }>',
    description: "List chores with today's completion status and child balances.",
    parameters: { type: 'object', properties: {} },
    example: 'const { chores } = await beacon.chores.list();',
    tool: 'beacon_list_chores',
  },
  {
    domain: 'chores',
    name: 'beacon.chores.getBalances',
    signature: 'getBalances(): Promise<{ balances }>',
    description: "Get each child's chore earnings balance.",
    parameters: { type: 'object', properties: {} },
    example: 'const { balances } = await beacon.chores.getBalances();',
    tool: 'beacon_get_balances',
  },
  {
    domain: 'chores',
    name: 'beacon.chores.processPayout',
    signature: 'processPayout(memberName: string, parentName: string): Promise<object>',
    description: "Pay out a child's balance (requires a parent name).",
    parameters: {
      type: 'object',
      properties: {
        memberName: { type: 'string' },
        parentName: { type: 'string' },
      },
      required: ['memberName', 'parentName'],
    },
    example: 'await beacon.chores.processPayout("Lennon", "Aaron");',
    tool: 'beacon_process_payout',
  },

  // ---- family ----
  {
    domain: 'family',
    name: 'beacon.family.listMembers',
    signature: 'listMembers(): Promise<{ members }>',
    description: 'List family members (PIN hashes are not returned; hasPin flag is).',
    parameters: { type: 'object', properties: {} },
    example: 'const { members } = await beacon.family.listMembers();',
    tool: 'beacon_list_family_members',
  },

  // ---- meals ----
  {
    domain: 'meals',
    name: 'beacon.meals.getPlan',
    signature: 'getPlan({ date?, days? }?): Promise<{ date, days, entries }>',
    description: 'Get meal plan entries for a date range (default: today).',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD' },
        days: { type: 'number' },
      },
    },
    example: 'const { entries } = await beacon.meals.getPlan({ days: 7 });',
    tool: 'beacon_get_meal_plan',
  },
  {
    domain: 'meals',
    name: 'beacon.meals.setPlan',
    signature: 'setPlan({ entries, replace? }): Promise<{ success, count }>',
    description: 'Merge meal plan entries by date + meal_type, or replace the whole plan.',
    parameters: {
      type: 'object',
      properties: {
        entries: { type: 'array' },
        replace: { type: 'boolean' },
      },
      required: ['entries'],
    },
    example: 'await beacon.meals.setPlan({ entries: [{ date: "2026-04-07", meal_type: "Dinner", name: "Tacos" }] });',
    tool: 'beacon_set_meal_plan',
  },

  // ---- settings / devices (data-store helpers) ----
  {
    domain: 'settings',
    name: 'beacon.settings.get',
    signature: 'get(): Promise<object>',
    description: 'Read Beacon settings from beacon-settings.json. Sensitive keys (guestPin, tokens) are redacted.',
    parameters: { type: 'object', properties: {} },
    example: 'const settings = await beacon.settings.get();',
  },
  {
    domain: 'settings',
    name: 'beacon.settings.update',
    signature: 'update(patch: object): Promise<object>',
    description: 'Shallow-merge a patch into beacon-settings.json and return the redacted result.',
    parameters: {
      type: 'object',
      properties: {
        patch: { type: 'object', description: 'Partial settings object to merge' },
      },
      required: ['patch'],
    },
    example: 'await beacon.settings.update({ familyName: "Sachs", choresResetTime: "04:00" });',
  },
  {
    domain: 'devices',
    name: 'beacon.devices.list',
    signature: 'list(): Promise<{ devices }>',
    description: 'List paired Beacon devices and access tokens (no session secrets).',
    parameters: { type: 'object', properties: {} },
    example: 'const { devices } = await beacon.devices.list();',
  },
];

const CODE_MODE_TOOLS = [
  {
    name: 'search',
    description:
      'Search the typed beacon.* API catalog used by Code Mode. Pass a free-text query and/or a domain ' +
      `(${DOMAINS.join(', ')}). Returns method names, signatures, parameter schemas, and examples. ` +
      'Call this before execute when you need method details.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Free-text search across method names, signatures, and descriptions',
        },
        domain: {
          type: 'string',
          enum: DOMAINS,
          description: 'Limit results to one SDK namespace',
        },
      },
    },
  },
  {
    name: 'execute',
    description:
      'Run a short JavaScript async snippet against the injected `beacon` SDK. The snippet may be a ' +
      'function body (return a value) or an async arrow function. Use search() first to learn method ' +
      'signatures. Code runs in an isolated worker thread (no host env secrets) with an inner vm ' +
      'sandbox — no process, require, fs, or fetch; only `beacon` and a captured console. Returns ' +
      '{ result, logs, error? }. Timeout defaults to 8s and terminates the worker.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description:
            'JavaScript to run. Prefer an async body that returns a value, e.g. ' +
            '`const m = await beacon.family.listMembers(); return m;`',
        },
      },
      required: ['code'],
    },
  },
];

function resolveMcpMode(argv = process.argv, env = process.env) {
  if (Array.isArray(argv) && argv.includes('--code-mode')) return 'code';
  const raw = String(env.MCP_MODE || 'classic').toLowerCase().trim();
  if (raw === 'code' || raw === 'both' || raw === 'classic') return raw;
  return 'classic';
}

function toolsForMode(mode, classicTools) {
  if (mode === 'code') return CODE_MODE_TOOLS.slice();
  if (mode === 'both') return classicTools.concat(CODE_MODE_TOOLS);
  return classicTools.slice();
}

function searchCatalog({ query, domain } = {}) {
  const domainFilter = typeof domain === 'string' && domain.trim()
    ? domain.trim().toLowerCase()
    : '';
  if (domainFilter && !DOMAINS.includes(domainFilter)) {
    return {
      error: `Unknown domain "${domain}". Valid domains: ${DOMAINS.join(', ')}`,
      domains: DOMAINS.slice(),
      methods: [],
    };
  }

  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  const methods = SDK_CATALOG.filter((entry) => {
    if (domainFilter && entry.domain !== domainFilter) return false;
    if (!q) return true;
    const haystack = [
      entry.name,
      entry.signature,
      entry.description,
      entry.example,
      entry.tool || '',
      JSON.stringify(entry.parameters || {}),
    ].join('\n').toLowerCase();
    return q.split(/\s+/).every((token) => haystack.includes(token));
  }).map((entry) => ({
    name: entry.name,
    domain: entry.domain,
    signature: entry.signature,
    description: entry.description,
    parameters: entry.parameters,
    example: entry.example,
    ...(entry.tool ? { classicTool: entry.tool } : {}),
  }));

  return {
    query: q || null,
    domain: domainFilter || null,
    count: methods.length,
    domains: DOMAINS.slice(),
    methods,
  };
}

function isSensitiveSettingKey(key) {
  const lower = String(key || '').toLowerCase();
  if (SENSITIVE_SETTING_KEYS.has(key) || SENSITIVE_SETTING_KEYS.has(lower)) return true;
  return /(?:token|secret|password|apikey|api_key|pin)$/i.test(String(key || ''));
}

function redactSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return settings;
  const out = {};
  for (const [key, value] of Object.entries(settings)) {
    if (isSensitiveSettingKey(key)) {
      if (key === 'guestPin' || key.toLowerCase() === 'guestpin') {
        out.guestPinSet = typeof value === 'string' && value.length > 0;
      } else {
        out[`${key}Set`] = value != null && String(value).length > 0;
      }
      continue;
    }
    out[key] = value;
  }
  return out;
}

function readSettingsFile(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, SETTINGS_FILE), 'utf8'));
  } catch (err) {
    if (err && err.code === 'ENOENT') return {};
    throw new Error(`Could not read ${SETTINGS_FILE}: ${err.message}`);
  }
}

function writeSettingsFile(dataDir, settings) {
  fs.mkdirSync(dataDir, { recursive: true });
  const fp = path.join(dataDir, SETTINGS_FILE);
  const tmp = `${fp}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(tmp, fp);
}

async function listPairedDevices(dataDir) {
  const store = createSessionStore({ dataDir });
  await store.load();
  return { devices: store.list() };
}

/**
 * Build the injected `beacon` SDK. Methods map to classic handleTool calls
 * (or local settings/devices helpers). The object graph is frozen so sandbox
 * code cannot replace namespaces.
 */
function createBeaconSdk({ handleTool, dataDir }) {
  if (typeof handleTool !== 'function') {
    throw new Error('createBeaconSdk requires handleTool');
  }
  if (!dataDir || typeof dataDir !== 'string') {
    throw new Error('createBeaconSdk requires dataDir');
  }

  const call = (name, args) => handleTool(name, args || {});

  const sdk = {
    lists: Object.freeze({
      addItem: (listName, item) => call('beacon_add_list_item', { list_name: listName, item }),
      getItems: (listName) => call('beacon_get_list_items', { list_name: listName }),
      checkItem: (listName, item) => call('beacon_check_item', { list_name: listName, item }),
      uncheckItem: (listName, item) => call('beacon_uncheck_item', { list_name: listName, item }),
    }),
    calendar: Object.freeze({
      get: (daysAhead) => call('beacon_get_calendar', {
        days_ahead: daysAhead == null ? undefined : daysAhead,
      }),
      createEvent: (opts = {}) => call('beacon_create_event', {
        calendar: opts.calendar,
        summary: opts.summary,
        start: opts.start,
        end: opts.end,
        all_day: opts.all_day,
      }),
    }),
    media: Object.freeze({
      listPlayers: () => call('beacon_get_media_players', {}),
      control: (entityId, action, volumeLevel) => call('beacon_media_control', {
        entity_id: entityId,
        action,
        volume_level: volumeLevel,
      }),
    }),
    weather: Object.freeze({
      get: (entityId) => call('beacon_get_weather', {
        entity_id: entityId,
      }),
    }),
    chores: Object.freeze({
      manage: (opts = {}) => call('beacon_manage_chore', opts),
      create: (opts = {}) => call('beacon_create_chore', opts),
      update: (opts = {}) => call('beacon_update_chore', opts),
      delete: (choreName) => call('beacon_delete_chore', { chore_name: choreName }),
      list: () => call('beacon_list_chores', {}),
      getBalances: () => call('beacon_get_balances', {}),
      processPayout: (memberName, parentName) => call('beacon_process_payout', {
        member_name: memberName,
        parent_name: parentName,
      }),
    }),
    family: Object.freeze({
      listMembers: () => call('beacon_list_family_members', {}),
    }),
    meals: Object.freeze({
      getPlan: (opts = {}) => call('beacon_get_meal_plan', opts || {}),
      setPlan: (opts = {}) => call('beacon_set_meal_plan', opts),
    }),
    settings: Object.freeze({
      get: async () => redactSettings(readSettingsFile(dataDir)),
      update: async (patch) => {
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
          throw new Error('beacon.settings.update expects a plain object patch');
        }
        const current = readSettingsFile(dataDir);
        const next = { ...current };
        for (const [key, value] of Object.entries(patch)) {
          if (isSensitiveSettingKey(key) && key !== 'guestPin') {
            throw new Error(`Refusing to write sensitive settings key "${key}" via Code Mode`);
          }
          next[key] = value;
        }
        writeSettingsFile(dataDir, next);
        return redactSettings(next);
      },
    }),
    devices: Object.freeze({
      list: () => listPairedDevices(dataDir),
    }),
  };

  return Object.freeze(sdk);
}

/**
 * JSON-clone RPC payloads so only structured-clone-safe data crosses the
 * worker boundary (no functions, prototypes, or host object identity).
 */
function jsonClone(value) {
  return JSON.parse(JSON.stringify(value === undefined ? null : value));
}

function validateRpcArgs(args) {
  if (!Array.isArray(args)) {
    throw new Error('RPC args must be an array');
  }
  return jsonClone(args);
}

/**
 * Resolve a dotted SDK path like "chores.list" on the parent-side beacon object.
 */
async function invokeBeaconMethod(beacon, method, args) {
  const pathParts = String(method || '').split('.').filter(Boolean);
  if (pathParts.length < 2) {
    throw new Error(`Invalid RPC method: ${method}`);
  }
  let target = beacon;
  for (const part of pathParts) {
    if (target == null || typeof target !== 'object') {
      throw new Error(`Unknown RPC method: ${method}`);
    }
    target = target[part];
  }
  if (typeof target !== 'function') {
    throw new Error(`Unknown RPC method: ${method}`);
  }
  const safeArgs = validateRpcArgs(args);
  const result = await target.apply(beacon, safeArgs);
  return jsonClone(result);
}

/**
 * Run user code in an isolated worker thread + inner vm context.
 * Host-realm builtins and the real beacon SDK never enter the worker.
 */
async function executeSandbox(code, beacon, options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : DEFAULT_EXECUTE_TIMEOUT_MS;
  const maxOutputBytes = Number.isFinite(options.maxOutputBytes) && options.maxOutputBytes > 0
    ? options.maxOutputBytes
    : DEFAULT_MAX_OUTPUT_BYTES;

  if (!beacon || typeof beacon !== 'object') {
    throw new Error('executeSandbox requires a beacon SDK object');
  }

  return new Promise((resolve) => {
    let settled = false;
    let worker = null;
    let timer = null;

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (worker) {
        try { worker.removeAllListeners(); } catch { /* ignore */ }
        try { worker.terminate(); } catch { /* ignore */ }
      }
      resolve(payload);
    };

    try {
      worker = new Worker(WORKER_PATH, {
        // Strip all host env so a worker-realm escape still cannot read
        // HASS_TOKEN / MCP_API_KEY / SUPERVISOR_TOKEN / etc.
        env: {},
        resourceLimits: {
          maxOldGenerationSizeMb: WORKER_MAX_OLD_GENERATION_MB,
          maxYoungGenerationSizeMb: WORKER_MAX_YOUNG_GENERATION_MB,
        },
        execArgv: [],
      });
    } catch (err) {
      finish({
        result: null,
        logs: [],
        error: err && err.message ? err.message : String(err),
      });
      return;
    }

    timer = setTimeout(() => {
      finish({
        result: null,
        logs: [],
        error: `Code execution timed out after ${timeoutMs}ms`,
      });
    }, timeoutMs);
    timer.unref?.();

    worker.on('message', async (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'rpc') {
        if (settled) return;
        try {
          const result = await invokeBeaconMethod(beacon, msg.method, msg.args);
          if (settled) return;
          worker.postMessage({
            type: 'rpc-result',
            id: msg.id,
            ok: true,
            result,
          });
        } catch (err) {
          if (settled) return;
          try {
            worker.postMessage({
              type: 'rpc-result',
              id: msg.id,
              ok: false,
              error: err && err.message ? err.message : String(err),
            });
          } catch {
            /* worker already dead */
          }
        }
        return;
      }

      if (msg.type === 'done') {
        const payload = msg.payload && typeof msg.payload === 'object'
          ? msg.payload
          : { result: null, logs: [], error: 'Empty worker result' };
        finish({
          result: Object.prototype.hasOwnProperty.call(payload, 'result') ? payload.result : null,
          logs: Array.isArray(payload.logs) ? payload.logs.slice(0, MAX_LOG_LINES) : [],
          ...(payload.error ? { error: String(payload.error) } : {}),
          ...(payload.truncated ? { truncated: true } : {}),
        });
      }
    });

    worker.on('error', (err) => {
      finish({
        result: null,
        logs: [],
        error: err && err.message ? err.message : String(err),
      });
    });

    worker.on('exit', (exitCode) => {
      if (settled) return;
      finish({
        result: null,
        logs: [],
        error: `Code worker exited unexpectedly (code ${exitCode})`,
      });
    });

    worker.postMessage({
      type: 'run',
      code: String(code || ''),
      maxOutputBytes,
      timeoutMs,
    });
  });
}

async function handleCodeModeTool(name, args, deps) {
  if (name === 'search') {
    return searchCatalog({
      query: args?.query,
      domain: args?.domain,
    });
  }

  if (name === 'execute') {
    const beacon = deps.beaconSdk || createBeaconSdk({
      handleTool: deps.handleTool,
      dataDir: deps.dataDir,
    });
    return executeSandbox(args?.code, beacon, {
      timeoutMs: deps.timeoutMs,
      maxOutputBytes: deps.maxOutputBytes,
    });
  }

  throw new Error(`Unknown Code Mode tool: ${name}`);
}

function isCodeModeTool(name) {
  return name === 'search' || name === 'execute';
}

module.exports = {
  DOMAINS,
  SDK_CATALOG,
  CODE_MODE_TOOLS,
  DEFAULT_EXECUTE_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_BYTES,
  resolveMcpMode,
  toolsForMode,
  searchCatalog,
  createBeaconSdk,
  executeSandbox,
  handleCodeModeTool,
  isCodeModeTool,
  redactSettings,
  readSettingsFile,
  writeSettingsFile,
};
