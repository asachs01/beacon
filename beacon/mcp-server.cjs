#!/usr/bin/env node
/**
 * Beacon MCP Server — JSON-RPC 2.0 over stdio (no dependencies).
 *
 * Exposes Beacon / Home Assistant features as MCP tools so an LLM agent
 * can control lists, calendars, media players, weather, and chores.
 *
 * Also serves the Claude Code plugin as MCP resources and prompts.
 * claude-plugin/ next to this file is the only copy of that markdown
 * (override with BEACON_PLUGIN_ROOT). Skills are resources
 * (beacon://skills/<dir>) and slash commands are prompts. A new skill
 * directory is picked up on the next list call.
 *
 * Environment variables:
 *   SUPERVISOR_TOKEN  — HA long-lived access token (required)
 *   HA_URL            — HA base URL (default: http://supervisor/core)
 *   DATA_DIR          — Beacon persistent data dir (default: /data)
 *   MCP_TRANSPORT     — `http` (or `--http`) selects the HTTP transport.
 *                       stdio is the default and stays a local process.
 *   MCP_API_KEY       — required for HTTP. At least 32 characters, or the
 *                       process refuses to listen. Compared in constant time.
 *   MCP_PORT          — HTTP port (default 3001)
 *   MCP_MODE          — `classic` (default), `code`, or `both`. Controls which
 *                       tools `/mcp` and stdio advertise. `/mcp/code` always
 *                       exposes Code Mode (`search` + `execute`) only.
 *                       `--code-mode` forces code mode for stdio.
 *   BEACON_PLUGIN_ROOT — directory that contains skills/ and commands/.
 *                       Default: claude-plugin/ next to this file.
 */

'use strict';

const crypto = require('crypto');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
// Same local-day rule as src/api/date-keys.ts. That module is TypeScript; this
// server is CommonJS, so it loads the shared .cjs implementation directly.
const { addCalendarDays, localDayKey } = require('./src/api/local-day-key.cjs');
const { choreDayKey, resetTimeFromSettings } = require('./src/api/chore-day.cjs');
const {
  choreDayStatus,
  isScheduledOn,
  normalizeDaysOfWeek,
  countCompletionsInPeriod,
  weekStartsOnFromSettings,
} = require('./lib/chore-due.cjs');
const { applyMealMigration, mergeMealPlan, writeMealPlan } = require('./lib/meal-plan-files.cjs');
const { migrateFamilyPins, migrateKidDisplayStyles, toPublicMembers } = require('./lib/family-pins.cjs');
const {
  CatalogError,
  getPrompt,
  listPromptDefinitions,
  listSkillResources,
  readSkillResource,
  resolvePluginRoot,
} = require('./lib/plugin-catalog.cjs');
const {
  CODE_MODE_TOOLS,
  resolveMcpMode,
  toolsForMode,
  handleCodeModeTool,
  isCodeModeTool,
  createBeaconSdk,
} = require('./lib/mcp-code-mode.cjs');

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const SUPERVISOR_TOKEN = process.env.SUPERVISOR_TOKEN || '';
const HA_URL = (process.env.HA_URL || 'http://supervisor/core').replace(/\/+$/, '');
const DATA_DIR = process.env.DATA_DIR || '/data';

const MCP_SERVER_INFO = {
  name: 'beacon',
  version: '1.0.0',
};

// ---------------------------------------------------------------------------
// Logging (stderr only — stdout is reserved for JSON-RPC)
// ---------------------------------------------------------------------------

function log(...args) {
  process.stderr.write(`[beacon-mcp] ${args.join(' ')}\n`);
}

// ---------------------------------------------------------------------------
// HTTP helper — call the HA REST API
// ---------------------------------------------------------------------------

function haRequest(method, apiPath, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${HA_URL}${apiPath}`);
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;

    const options = {
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method,
      headers: {
        Authorization: `Bearer ${SUPERVISOR_TOKEN}`,
        'Content-Type': 'application/json',
      },
    };

    const bodyBuf = body != null ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    if (bodyBuf) {
      options.headers['Content-Length'] = bodyBuf.length;
    }

    const req = transport.request(options, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = raw;
        }
        if (res.statusCode >= 400) {
          reject(new Error(`HA API ${res.statusCode}: ${typeof parsed === 'string' ? parsed : JSON.stringify(parsed)}`));
        } else {
          resolve(parsed);
        }
      });
    });

    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// Entity ID resolution helpers
// ---------------------------------------------------------------------------

/** Convert a friendly list name like "grocery" or "shopping list" to a todo.* entity_id. */
async function resolveListEntityId(listName) {
  const states = await haRequest('GET', '/api/states');
  const todos = states.filter(
    (s) => s.entity_id.startsWith('todo.') && s.state !== 'unavailable'
  );

  // Try exact entity_id match first
  const exact = todos.find((s) => s.entity_id === listName || s.entity_id === `todo.${listName}`);
  if (exact) return exact.entity_id;

  // Fuzzy match on friendly_name
  const lower = listName.toLowerCase();
  const match = todos.find(
    (s) =>
      (s.attributes.friendly_name || '').toLowerCase().includes(lower) ||
      s.entity_id.toLowerCase().includes(lower.replace(/\s+/g, '_'))
  );
  if (match) return match.entity_id;

  throw new Error(
    `No todo list matching "${listName}". Available: ${todos.map((s) => s.attributes.friendly_name || s.entity_id).join(', ')}`
  );
}

/** Convert a friendly calendar name to a calendar.* entity_id. */
async function resolveCalendarEntityId(calendarName) {
  const calendars = await haRequest('GET', '/api/calendars');

  const exact = calendars.find(
    (c) => c.entity_id === calendarName || c.entity_id === `calendar.${calendarName}`
  );
  if (exact) return exact.entity_id;

  const lower = calendarName.toLowerCase();
  const match = calendars.find(
    (c) =>
      (c.name || '').toLowerCase().includes(lower) ||
      c.entity_id.toLowerCase().includes(lower.replace(/\s+/g, '_'))
  );
  if (match) return match.entity_id;

  throw new Error(
    `No calendar matching "${calendarName}". Available: ${calendars.map((c) => c.name || c.entity_id).join(', ')}`
  );
}

// ---------------------------------------------------------------------------
// Chore data helpers (reads/writes JSON files in DATA_DIR)
// ---------------------------------------------------------------------------

function readChoreSettings() {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'beacon-settings.json'), 'utf8'));
  } catch {
    return null;
  }
}

function readChoreResetTime() {
  return resetTimeFromSettings(readChoreSettings());
}

function readChoreWeekStartsOn() {
  return weekStartsOnFromSettings(readChoreSettings());
}

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * days_of_week from an MCP call: weekday names or 0–6. Returns sorted
 * numbers, [] for every day, or null when an entry is not a weekday.
 */
function parseDaysOfWeekArg(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const days = [];
  for (const entry of value) {
    if (typeof entry === 'number' || /^\d$/.test(String(entry).trim())) {
      const day = Number(entry);
      if (!Number.isInteger(day) || day < 0 || day > 6) return null;
      days.push(day);
      continue;
    }
    const name = String(entry).trim().toLowerCase();
    const day = name.length >= 2 ? WEEKDAY_NAMES.findIndex((full) => full.startsWith(name)) : -1;
    if (day === -1) return null;
    days.push(day);
  }
  const normalized = normalizeDaysOfWeek(days);
  return normalized.length === 7 ? [] : normalized;
}

function daysOfWeekLabel(chore) {
  const days = normalizeDaysOfWeek(chore && chore.daysOfWeek);
  return days.length === 0 ? 'Every day' : days.map((day) => WEEKDAY_LABELS[day]).join(', ');
}

function loadJson(filename) {
  const fp = path.join(DATA_DIR, filename);
  try {
    return JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch {
    return [];
  }
}

function saveJson(filename, data) {
  const fp = path.join(DATA_DIR, filename);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch { /* ignore */ }
  fs.writeFileSync(fp, JSON.stringify(data, null, 2), 'utf8');
}

/** Calculate a member's balance: total earned from completed chores minus payouts. */
function calculateBalance(memberId) {
  const chores = loadJson('beacon_chores.json');
  const completions = loadJson('beacon_completions.json');
  const payouts = loadJson('beacon_payouts.json');

  const choreMap = new Map(chores.map((c) => [c.id, c]));

  const earned = completions
    .filter((c) => c.member_id === memberId)
    .reduce((sum, c) => {
      const chore = choreMap.get(c.chore_id);
      return sum + (chore ? chore.value_cents || 0 : 0);
    }, 0);

  const paid = payouts
    .filter((p) => p.member_id === memberId)
    .reduce((sum, p) => sum + p.amount_cents, 0);

  return earned - paid;
}

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

const TOOLS = [
  {
    name: 'beacon_add_list_item',
    description: 'Add an item to a grocery or todo list in Home Assistant.',
    inputSchema: {
      type: 'object',
      properties: {
        list_name: { type: 'string', description: 'Name or entity_id of the todo list (e.g. "grocery", "todo.shopping_list")' },
        item: { type: 'string', description: 'The item text to add' },
      },
      required: ['list_name', 'item'],
    },
  },
  {
    name: 'beacon_get_list_items',
    description: 'Get all items from a grocery or todo list.',
    inputSchema: {
      type: 'object',
      properties: {
        list_name: { type: 'string', description: 'Name or entity_id of the todo list' },
      },
      required: ['list_name'],
    },
  },
  {
    name: 'beacon_check_item',
    description: 'Mark a list item as completed.',
    inputSchema: {
      type: 'object',
      properties: {
        list_name: { type: 'string', description: 'Name or entity_id of the todo list' },
        item: { type: 'string', description: 'The item text to mark as completed' },
      },
      required: ['list_name', 'item'],
    },
  },
  {
    name: 'beacon_uncheck_item',
    description: 'Mark a list item as needs_action (uncomplete it).',
    inputSchema: {
      type: 'object',
      properties: {
        list_name: { type: 'string', description: 'Name or entity_id of the todo list' },
        item: { type: 'string', description: 'The item text to uncheck' },
      },
      required: ['list_name', 'item'],
    },
  },
  {
    name: 'beacon_get_calendar',
    description: "Get calendar events for today (and optionally upcoming days).",
    inputSchema: {
      type: 'object',
      properties: {
        days_ahead: { type: 'number', description: 'Number of days ahead to fetch (default 0 = today only)' },
      },
    },
  },
  {
    name: 'beacon_create_event',
    description: 'Create a calendar event in Home Assistant.',
    inputSchema: {
      type: 'object',
      properties: {
        calendar: { type: 'string', description: 'Calendar name or entity_id' },
        summary: { type: 'string', description: 'Event title' },
        start: { type: 'string', description: 'Start time (ISO 8601 datetime or YYYY-MM-DD for all-day)' },
        end: { type: 'string', description: 'End time (ISO 8601 datetime or YYYY-MM-DD for all-day)' },
        all_day: { type: 'boolean', description: 'Whether this is an all-day event' },
      },
      required: ['calendar', 'summary', 'start', 'end'],
    },
  },
  {
    name: 'beacon_get_media_players',
    description: 'List all media players and their current states.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'beacon_media_control',
    description: 'Control a media player (play, pause, next, previous, volume).',
    inputSchema: {
      type: 'object',
      properties: {
        entity_id: { type: 'string', description: 'The media_player.* entity_id' },
        action: {
          type: 'string',
          enum: ['play', 'pause', 'next', 'previous', 'volume'],
          description: 'The control action',
        },
        volume_level: { type: 'number', description: 'Volume level 0.0-1.0 (required when action is "volume")' },
      },
      required: ['entity_id', 'action'],
    },
  },
  {
    name: 'beacon_get_weather',
    description: 'Get current weather from Home Assistant.',
    inputSchema: {
      type: 'object',
      properties: {
        entity_id: { type: 'string', description: 'Weather entity (default: weather.home)' },
      },
    },
  },
  {
    name: 'beacon_manage_chore',
    description: 'Complete or uncomplete a chore for a family member. Reads/writes Beacon chore data.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['complete', 'uncomplete'], description: 'complete or uncomplete' },
        chore_name: { type: 'string', description: 'Name of the chore' },
        member_name: { type: 'string', description: 'Name of the family member' },
      },
      required: ['action', 'chore_name', 'member_name'],
    },
  },
  {
    name: 'beacon_create_chore',
    description: 'Create a new chore. Assign it to family members by name.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Chore name (e.g. "Make bed", "Feed the dog")' },
        assigned_to: {
          type: 'array',
          items: { type: 'string' },
          description: 'Family member names to assign this chore to',
        },
        frequency: { type: 'string', enum: ['daily', 'weekly', 'once'], description: 'How often (default: daily)' },
        days_of_week: {
          type: 'array',
          items: { type: ['string', 'number'] },
          description: 'Days the chore runs: weekday names ("Tue", "Saturday") or numbers 0 Sunday–6 Saturday. On other days it is off the chart and does not break a streak. Omit, [] or all seven for every day.',
        },
        max_completions: { type: 'number', description: 'Max times per frequency period (e.g. 3 = can earn up to 3x/week). Omit or null for unlimited.' },
        value_cents: { type: 'number', description: 'Payout value in cents (default: 0)' },
        icon: { type: 'string', description: 'Emoji icon (default: 🧹)' },
      },
      required: ['name'],
    },
  },
  {
    name: 'beacon_update_chore',
    description: 'Update an existing chore by name or ID.',
    inputSchema: {
      type: 'object',
      properties: {
        chore_name: { type: 'string', description: 'Name (or ID) of the chore to update' },
        name: { type: 'string', description: 'New name' },
        assigned_to: { type: 'array', items: { type: 'string' }, description: 'New assigned member names' },
        frequency: { type: 'string', enum: ['daily', 'weekly', 'once'] },
        days_of_week: {
          type: 'array',
          items: { type: ['string', 'number'] },
          description: 'Days the chore runs: weekday names ("Tue", "Saturday") or numbers 0 Sunday–6 Saturday. On other days it is off the chart and does not break a streak. [] or all seven for every day; omit to leave unchanged.',
        },
        max_completions: { type: 'number', description: 'Max times per frequency period. Set to 0 or null to remove limit.' },
        value_cents: { type: 'number' },
        icon: { type: 'string' },
      },
      required: ['chore_name'],
    },
  },
  {
    name: 'beacon_delete_chore',
    description: 'Delete a chore by name or ID.',
    inputSchema: {
      type: 'object',
      properties: {
        chore_name: { type: 'string', description: 'Name (or ID) of the chore to delete' },
      },
      required: ['chore_name'],
    },
  },
  {
    name: 'beacon_list_chores',
    description: 'List all chores with their definitions and today\'s completion status. Includes balance info per child member.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'beacon_get_balances',
    description: 'Get each child family member\'s current chore earnings balance (earned minus payouts).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'beacon_process_payout',
    description: 'Process a payout for a specific child, zeroing their balance and creating a payout record.',
    inputSchema: {
      type: 'object',
      properties: {
        member_name: { type: 'string', description: 'Name of the child to pay out' },
        parent_name: { type: 'string', description: 'Name of the parent processing the payout' },
      },
      required: ['member_name', 'parent_name'],
    },
  },
  {
    name: 'beacon_list_family_members',
    description: 'List all family members (name, role, avatar, calendar).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'beacon_get_meal_plan',
    description: 'Get meal plan entries from the Beacon data store. Returns meals for today by default, or a date range.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Date to fetch (YYYY-MM-DD, default: today)' },
        days: { type: 'number', description: 'Number of days to include (default: 1)' },
      },
    },
  },
  {
    name: 'beacon_set_meal_plan',
    description: 'Update meals in Beacon\'s meal plan. Default mode is merge: each entry upserts the one slot for its date and meal_type, and an entry with no id still matches on date and meal_type. A null or empty name clears that slot, removing every entry for that date and meal_type. Meals on other dates are left untouched. Set replace to true to replace the whole plan with the entries array, which is the previous replace-all behavior.',
    inputSchema: {
      type: 'object',
      properties: {
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              date: { type: 'string', description: 'YYYY-MM-DD' },
              meal_type: { type: 'string', enum: ['Breakfast', 'Lunch', 'Dinner', 'Snack'] },
              name: { type: 'string', description: 'Meal name. Null or an empty string clears the date + meal_type slot.' },
              recipe_id: { type: 'string', description: 'Optional recipe ID' },
              id: { type: 'string', description: 'Optional entry id. Entries with no id match on date and meal_type.' },
              notes: { type: 'string', description: 'Optional note' },
            },
            required: ['date', 'meal_type'],
          },
          description: 'Meals to merge into the plan. With replace: true, this array becomes the entire plan.',
        },
        replace: {
          type: 'boolean',
          description: 'When true, replace the whole plan with entries. When omitted or false, merge by date and meal_type.',
        },
      },
      required: ['entries'],
    },
  },
];

// ---------------------------------------------------------------------------
// Tool handlers
// ---------------------------------------------------------------------------

async function handleTool(name, args) {
  switch (name) {
    // ---- Lists ----
    case 'beacon_add_list_item': {
      const entityId = await resolveListEntityId(args.list_name);
      await haRequest('POST', '/api/services/todo/add_item', {
        entity_id: entityId,
        item: args.item,
      });
      return { success: true, message: `Added "${args.item}" to ${entityId}` };
    }

    case 'beacon_get_list_items': {
      const entityId = await resolveListEntityId(args.list_name);
      const resp = await haRequest('POST', '/api/services/todo/get_items?return_response', {
        entity_id: entityId,
      });
      const items = resp?.service_response?.[entityId]?.items || [];
      return { entity_id: entityId, items };
    }

    case 'beacon_check_item': {
      const entityId = await resolveListEntityId(args.list_name);
      await haRequest('POST', '/api/services/todo/update_item', {
        entity_id: entityId,
        item: args.item,
        status: 'completed',
      });
      return { success: true, message: `Checked off "${args.item}" in ${entityId}` };
    }

    case 'beacon_uncheck_item': {
      const entityId = await resolveListEntityId(args.list_name);
      await haRequest('POST', '/api/services/todo/update_item', {
        entity_id: entityId,
        item: args.item,
        status: 'needs_action',
      });
      return { success: true, message: `Unchecked "${args.item}" in ${entityId}` };
    }

    // ---- Calendar ----
    case 'beacon_get_calendar': {
      const daysAhead = args.days_ahead ?? 0;
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const end = new Date(start);
      end.setDate(end.getDate() + daysAhead + 1);

      const startStr = start.toISOString();
      const endStr = end.toISOString();

      const calendars = await haRequest('GET', '/api/calendars');
      const results = {};

      for (const cal of calendars) {
        try {
          const events = await haRequest(
            'GET',
            `/api/calendars/${cal.entity_id}?start=${encodeURIComponent(startStr)}&end=${encodeURIComponent(endStr)}`
          );
          if (events && events.length > 0) {
            results[cal.name || cal.entity_id] = events;
          }
        } catch {
          // skip unavailable calendars
        }
      }

      return { start: startStr, end: endStr, calendars: results };
    }

    case 'beacon_create_event': {
      const entityId = await resolveCalendarEntityId(args.calendar);
      const serviceData = {
        entity_id: entityId,
        summary: args.summary,
      };

      if (args.all_day) {
        serviceData.start_date = args.start;
        serviceData.end_date = args.end;
      } else {
        serviceData.start_date_time = args.start;
        serviceData.end_date_time = args.end;
      }

      await haRequest('POST', '/api/services/calendar/create_event', serviceData);
      return { success: true, message: `Created event "${args.summary}" on ${entityId}` };
    }

    // ---- Media Players ----
    case 'beacon_get_media_players': {
      const states = await haRequest('GET', '/api/states');
      const players = states
        .filter((s) => s.entity_id.startsWith('media_player.'))
        .map((s) => ({
          entity_id: s.entity_id,
          state: s.state,
          friendly_name: s.attributes.friendly_name,
          media_title: s.attributes.media_title || null,
          media_artist: s.attributes.media_artist || null,
          volume_level: s.attributes.volume_level ?? null,
          source: s.attributes.source || null,
        }));
      return { players };
    }

    case 'beacon_media_control': {
      const { entity_id, action, volume_level } = args;
      const serviceMap = {
        play: 'media_play',
        pause: 'media_pause',
        next: 'media_next_track',
        previous: 'media_previous_track',
        volume: 'volume_set',
      };

      const service = serviceMap[action];
      if (!service) throw new Error(`Unknown media action: ${action}`);

      const data = { entity_id };
      if (action === 'volume') {
        if (volume_level == null) throw new Error('volume_level is required for volume action');
        data.volume_level = volume_level;
      }

      await haRequest('POST', `/api/services/media_player/${service}`, data);
      return { success: true, message: `${action} on ${entity_id}` };
    }

    // ---- Weather ----
    case 'beacon_get_weather': {
      const entityId = args.entity_id || 'weather.home';
      const states = await haRequest('GET', '/api/states');
      const weather = states.find((s) => s.entity_id === entityId);
      if (!weather) throw new Error(`Weather entity "${entityId}" not found`);
      return {
        entity_id: weather.entity_id,
        state: weather.state,
        temperature: weather.attributes.temperature,
        temperature_unit: weather.attributes.temperature_unit,
        humidity: weather.attributes.humidity,
        wind_speed: weather.attributes.wind_speed,
        wind_bearing: weather.attributes.wind_bearing,
        pressure: weather.attributes.pressure,
        forecast: weather.attributes.forecast || [],
      };
    }

    // ---- Chores ----
    case 'beacon_manage_chore': {
      const { action, chore_name, member_name } = args;
      const chores = loadJson('beacon_chores.json');
      const members = loadJson('beacon_family_members.json');
      let completions = loadJson('beacon_completions.json');

      // Find the chore by name (case-insensitive)
      const chore = chores.find(
        (c) => c.name.toLowerCase() === chore_name.toLowerCase()
      );
      if (!chore) {
        return {
          success: false,
          error: `Chore "${chore_name}" not found. Available: ${chores.map((c) => c.name).join(', ') || '(none)'}`,
        };
      }

      // Find the member by name (case-insensitive)
      const member = members.find(
        (m) => m.name.toLowerCase() === member_name.toLowerCase()
      );
      if (!member) {
        return {
          success: false,
          error: `Member "${member_name}" not found. Available: ${members.map((m) => m.name).join(', ') || '(none)'}`,
        };
      }

      if (action === 'complete') {
        const resetTime = readChoreResetTime();
        const weekStartsOn = readChoreWeekStartsOn();
        const choreDay = choreDayKey(undefined, null, resetTime);
        const periodInput = {
          chore,
          choreDay,
          completions,
          memberId: member.id,
          timeZone: null,
          resetTime,
          weekStartsOn,
        };
        if (!isScheduledOn(chore, choreDay)) {
          return {
            success: false,
            error: `"${chore.name}" is not scheduled today. It runs on: ${daysOfWeekLabel(chore)}.`,
          };
        }
        // max_completions is an extra cap inside the same period. Without it,
        // one covering completion is enough: the chart, chores-left, and
        // privileges all use choreDayStatus.
        if (chore.max_completions && chore.frequency !== 'once') {
          const periodCount = countCompletionsInPeriod(periodInput);
          if (periodCount >= chore.max_completions) {
            return {
              success: false,
              error: `${member.name} has already completed "${chore.name}" ${periodCount}/${chore.max_completions} times this ${chore.frequency === 'daily' ? 'day' : 'week'}`,
            };
          }
        } else if (!choreDayStatus(periodInput).due) {
          return {
            success: true,
            already: true,
            message: `${member.name} has already completed "${chore.name}"`,
          };
        }

        const completion = {
          chore_id: chore.id,
          member_id: member.id,
          completed_at: new Date().toISOString(),
        };
        completions.push(completion);
        saveJson('beacon_completions.json', completions);
        return { success: true, message: `${member.name} completed "${chore.name}"` };
      }

      if (action === 'uncomplete') {
        const before = completions.length;
        completions = completions.filter(
          (c) => !(c.chore_id === chore.id && c.member_id === member.id)
        );
        saveJson('beacon_completions.json', completions);
        return {
          success: true,
          message: `Uncompleted "${chore.name}" for ${member.name}`,
          removed: before - completions.length,
        };
      }

      throw new Error(`Unknown action: ${action}`);
    }

    case 'beacon_create_chore': {
      const chores = loadJson('beacon_chores.json');
      const members = loadJson('beacon_family_members.json');

      // Check for duplicate name
      if (chores.some((c) => c.name.toLowerCase() === args.name.toLowerCase())) {
        return { success: false, error: `Chore "${args.name}" already exists` };
      }

      // Resolve assigned member names to IDs
      const assignedIds = [];
      for (const memberName of (args.assigned_to || [])) {
        const member = members.find(
          (m) => m.name.toLowerCase() === memberName.toLowerCase()
        );
        if (!member) {
          return {
            success: false,
            error: `Member "${memberName}" not found. Available: ${members.map((m) => m.name).join(', ') || '(none)'}`,
          };
        }
        assignedIds.push(member.id);
      }

      const daysOfWeek = parseDaysOfWeekArg(args.days_of_week);
      if (daysOfWeek === null) {
        return { success: false, error: 'days_of_week must be weekday names (e.g. "Tue") or numbers 0 (Sunday) to 6 (Saturday)' };
      }

      const newChore = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: args.name,
        assigned_to: assignedIds,
        frequency: args.frequency || 'daily',
        ...(daysOfWeek.length > 0 ? { daysOfWeek } : {}),
        max_completions: args.max_completions || undefined,
        value_cents: args.value_cents || 0,
        icon: args.icon || '🧹',
      };

      chores.push(newChore);
      saveJson('beacon_chores.json', chores);
      return { success: true, chore: newChore };
    }

    case 'beacon_update_chore': {
      const chores = loadJson('beacon_chores.json');
      const members = loadJson('beacon_family_members.json');
      const idx = chores.findIndex(
        (c) => c.name.toLowerCase() === args.chore_name.toLowerCase() || c.id === args.chore_name
      );
      if (idx === -1) {
        return {
          success: false,
          error: `Chore "${args.chore_name}" not found. Available: ${chores.map((c) => c.name).join(', ') || '(none)'}`,
        };
      }

      if (args.days_of_week !== undefined) {
        const daysOfWeek = parseDaysOfWeekArg(args.days_of_week);
        if (daysOfWeek === null) {
          return { success: false, error: 'days_of_week must be weekday names (e.g. "Tue") or numbers 0 (Sunday) to 6 (Saturday)' };
        }
        if (daysOfWeek.length > 0) chores[idx].daysOfWeek = daysOfWeek;
        else delete chores[idx].daysOfWeek;
      }
      if (args.name) chores[idx].name = args.name;
      if (args.frequency) chores[idx].frequency = args.frequency;
      if (args.max_completions !== undefined) {
        chores[idx].max_completions = args.max_completions || undefined; // 0/null removes limit
      }
      if (args.value_cents !== undefined) chores[idx].value_cents = args.value_cents;
      if (args.icon) chores[idx].icon = args.icon;

      if (args.assigned_to) {
        const assignedIds = [];
        for (const memberName of args.assigned_to) {
          const member = members.find(
            (m) => m.name.toLowerCase() === memberName.toLowerCase()
          );
          if (!member) {
            return { success: false, error: `Member "${memberName}" not found` };
          }
          assignedIds.push(member.id);
        }
        chores[idx].assigned_to = assignedIds;
      }

      saveJson('beacon_chores.json', chores);
      return { success: true, chore: chores[idx] };
    }

    case 'beacon_delete_chore': {
      const chores = loadJson('beacon_chores.json');
      const idx = chores.findIndex(
        (c) => c.name.toLowerCase() === args.chore_name.toLowerCase() || c.id === args.chore_name
      );
      if (idx === -1) {
        return {
          success: false,
          error: `Chore "${args.chore_name}" not found. Available: ${chores.map((c) => c.name).join(', ') || '(none)'}`,
        };
      }
      const removed = chores.splice(idx, 1)[0];
      saveJson('beacon_chores.json', chores);

      // Also clean up completions for this chore
      let completions = loadJson('beacon_completions.json');
      completions = completions.filter((c) => c.chore_id !== removed.id);
      saveJson('beacon_completions.json', completions);

      return { success: true, message: `Deleted chore "${removed.name}"` };
    }

    case 'beacon_list_chores': {
      const chores = loadJson('beacon_chores.json');
      const members = loadJson('beacon_family_members.json');
      const completions = loadJson('beacon_completions.json');

      const resetTime = readChoreResetTime();
      const weekStartsOn = readChoreWeekStartsOn();
      const todayStr = choreDayKey(undefined, null, resetTime);
      const memberName = (memberId) => members.find((m) => m.id === memberId)?.name || memberId;

      const result = chores.map((chore) => {
        const statusFor = (memberId) => choreDayStatus({
          chore,
          choreDay: todayStr,
          completions,
          memberId,
          timeZone: null,
          resetTime,
          weekStartsOn,
        });
        const assigned = Array.isArray(chore.assigned_to) ? chore.assigned_to : [];
        const entry = {
          ...chore,
          assigned_to_names: assigned.map((id) => memberName(id)),
          days_of_week: daysOfWeekLabel(chore),
          scheduled_today: isScheduledOn(chore, todayStr),
          completed_today_by: assigned
            .filter((id) => statusFor(id).state === 'done')
            .map((id) => memberName(id)),
          due_for: assigned
            .filter((id) => statusFor(id).due)
            .map((id) => memberName(id)),
        };
        if (chore.max_completions) {
          entry.period_completions = {};
          for (const memberId of assigned) {
            const count = countCompletionsInPeriod({
              chore,
              choreDay: todayStr,
              completions,
              memberId,
              timeZone: null,
              resetTime,
              weekStartsOn,
            });
            entry.period_completions[memberName(memberId)] = `${count}/${chore.max_completions}`;
          }
        }
        return entry;
      });

      // Add balance info for child members
      const kidBalances = {};
      for (const member of members) {
        if (member.role === 'child') {
          const bal = calculateBalance(member.id);
          if (bal > 0) {
            kidBalances[member.name] = { balance_cents: bal, balance_display: `$${(bal / 100).toFixed(2)}` };
          }
        }
      }

      return { chores: result, member_balances: kidBalances };
    }

    case 'beacon_get_balances': {
      const members = loadJson('beacon_family_members.json');
      const balances = {};
      for (const member of members) {
        if (member.role === 'child') {
          const bal = calculateBalance(member.id);
          balances[member.name] = { member_id: member.id, balance_cents: bal, balance_display: `$${(bal / 100).toFixed(2)}` };
        }
      }
      return { balances };
    }

    case 'beacon_process_payout': {
      const members = loadJson('beacon_family_members.json');

      const child = members.find(
        (m) => m.name.toLowerCase() === args.member_name.toLowerCase() && m.role === 'child'
      );
      if (!child) {
        return { success: false, error: `Child "${args.member_name}" not found. Available: ${members.filter((m) => m.role === 'child').map((m) => m.name).join(', ') || '(none)'}` };
      }

      const parent = members.find(
        (m) => m.name.toLowerCase() === args.parent_name.toLowerCase() && m.role === 'parent'
      );
      if (!parent) {
        return { success: false, error: `Parent "${args.parent_name}" not found. Available: ${members.filter((m) => m.role === 'parent').map((m) => m.name).join(', ') || '(none)'}` };
      }

      const balance = calculateBalance(child.id);
      if (balance <= 0) {
        return { success: false, error: `${child.name} has no balance to pay out (balance: $${(balance / 100).toFixed(2)})` };
      }

      const payouts = loadJson('beacon_payouts.json');
      const newPayout = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        member_id: child.id,
        amount_cents: balance,
        paid_by: parent.id,
        paid_at: new Date().toISOString(),
      };
      payouts.push(newPayout);
      saveJson('beacon_payouts.json', payouts);

      return { success: true, message: `Paid ${child.name} $${(balance / 100).toFixed(2)}`, payout: newPayout };
    }

    case 'beacon_list_family_members': {
      await migrateFamilyPins(DATA_DIR);
      await migrateKidDisplayStyles(DATA_DIR);
      const members = toPublicMembers(loadJson('beacon_family_members.json'));
      return { members };
    }

    case 'beacon_get_meal_plan': {
      const migrated = applyMealMigration(DATA_DIR);
      const allEntries = migrated.planMalformed ? [] : migrated.plan;
      // Stored meals are local YYYY-MM-DD keys. UTC's date is already tomorrow
      // at 18:00 in America/Phoenix and at 23:30 in America/New_York.
      const targetDate = args.date ? localDayKey(args.date) : localDayKey();
      const days = args.days || 1;

      const dates = new Set();
      for (let i = 0; i < days; i++) {
        const key = addCalendarDays(targetDate, i);
        if (key) dates.add(key);
      }

      const filtered = allEntries.filter((e) => dates.has(e.date));
      return { date: targetDate, days, entries: filtered };
    }

    case 'beacon_set_meal_plan': {
      const { entries: newEntries } = args;
      if (!Array.isArray(newEntries)) {
        return { success: false, error: 'entries must be an array' };
      }
      const migrated = applyMealMigration(DATA_DIR);
      if (args.replace === true) {
        // Previous replace-all behavior. The first rewrite is backed up.
        writeMealPlan(DATA_DIR, newEntries);
        return { success: true, count: newEntries.length };
      }
      if (migrated.planMalformed) {
        return {
          success: false,
          error: 'beacon_meal_plans.json is not a JSON array and was left unchanged',
        };
      }
      const merged = mergeMealPlan(migrated.plan, newEntries);
      writeMealPlan(DATA_DIR, merged);
      return { success: true, count: merged.length };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// ---------------------------------------------------------------------------
// JSON-RPC / MCP protocol
// ---------------------------------------------------------------------------

function makeResponse(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function makeError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function pluginRoot() {
  return resolvePluginRoot(__dirname, process.env.BEACON_PLUGIN_ROOT);
}

function catalogError(err) {
  return err instanceof CatalogError || err?.name === 'CatalogError';
}

/**
 * @param {object} msg JSON-RPC message
 * @param {{ mode?: 'classic'|'code'|'both' }} [options]
 *   `mode` selects which tools this connection advertises and accepts.
 *   HTTP `/mcp/code` always passes `code`. Default follows MCP_MODE / --code-mode.
 */
async function handleMessage(msg, options = {}) {
  const { id, method, params } = msg;
  const mode = options.mode || resolveMcpMode();
  const availableTools = toolsForMode(mode, TOOLS);
  const availableNames = new Set(availableTools.map((tool) => tool.name));

  switch (method) {
    case 'initialize':
      return makeResponse(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: {
          ...MCP_SERVER_INFO,
          ...(mode === 'code' ? { title: 'beacon-code-mode' } : {}),
        },
      });

    case 'notifications/initialized':
      // Client acknowledgement — no response needed
      return null;

    case 'tools/list':
      return makeResponse(id, { tools: availableTools });

    case 'resources/list':
      return makeResponse(id, { resources: listSkillResources(pluginRoot()) });

    case 'resources/read': {
      try {
        const content = readSkillResource(pluginRoot(), params?.uri);
        return makeResponse(id, { contents: [content] });
      } catch (err) {
        if (catalogError(err)) return makeError(id, -32602, err.message);
        throw err;
      }
    }

    case 'prompts/list':
      return makeResponse(id, { prompts: listPromptDefinitions(pluginRoot()) });

    case 'prompts/get': {
      try {
        const result = getPrompt(pluginRoot(), params?.name, params?.arguments);
        return makeResponse(id, result);
      } catch (err) {
        if (catalogError(err)) return makeError(id, -32602, err.message);
        throw err;
      }
    }

    case 'tools/call': {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};

      if (!availableNames.has(toolName)) {
        return makeResponse(id, {
          content: [{ type: 'text', text: `Error: Unknown tool: ${toolName}` }],
          isError: true,
        });
      }

      try {
        let result;
        if (isCodeModeTool(toolName)) {
          result = await handleCodeModeTool(toolName, toolArgs, {
            handleTool,
            dataDir: DATA_DIR,
          });
        } else {
          result = await handleTool(toolName, toolArgs);
        }
        return makeResponse(id, {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        });
      } catch (err) {
        return makeResponse(id, {
          content: [
            {
              type: 'text',
              text: `Error: ${err.message}`,
            },
          ],
          isError: true,
        });
      }
    }

    case 'ping':
      return makeResponse(id, {});

    default:
      // Unknown method — if it has an id, return method-not-found
      if (id != null) {
        return makeError(id, -32601, `Method not found: ${method}`);
      }
      // Notifications without id are silently ignored
      return null;
  }
}

const MIN_MCP_API_KEY_LENGTH = 32;
// sysexits EX_CONFIG. run.sh does not restart the process on this status.
const MCP_CONFIG_EXIT = 78;

function mcpApiKeyConfigured(key) {
  return typeof key === 'string' && key.length >= MIN_MCP_API_KEY_LENGTH;
}

/** SHA-256 both sides so timingSafeEqual never bails out on length. */
function apiKeyMatches(presented, expected) {
  const left = crypto.createHash('sha256').update(String(presented), 'utf8').digest();
  const right = crypto.createHash('sha256').update(String(expected), 'utf8').digest();
  return crypto.timingSafeEqual(left, right);
}

function presentedCredentials(req) {
  const header = String(req.headers?.authorization || '');
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(header);
  const raw = req.headers?.['x-api-key'];
  const apiKey = Array.isArray(raw) ? String(raw[0] || '') : (typeof raw === 'string' ? raw : '');
  return {
    bearer: bearer ? bearer[1] : '',
    apiKey,
  };
}

/** Both headers are compared even when the first one matches. */
function requestAuthorized(req, expectedKey) {
  const presented = presentedCredentials(req);
  const bearerOk = apiKeyMatches(presented.bearer, expectedKey);
  const headerOk = apiKeyMatches(presented.apiKey, expectedKey);
  return bearerOk || headerOk;
}

/**
 * HTTP transport. Returns null, and does not listen, unless apiKey is at
 * least 32 characters. Every request, including /health and CORS preflight,
 * requires that key as Authorization: Bearer or X-API-Key.
 */
function createMcpHttpServer(options = {}) {
  const apiKey = Object.prototype.hasOwnProperty.call(options, 'apiKey')
    ? options.apiKey
    : (process.env.MCP_API_KEY || '');
  if (!mcpApiKeyConfigured(apiKey)) return null;

  /** Per-session SSE connections keyed by session ID */
  const sseClients = new Map();

  function collectBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > 1024 * 1024) { req.destroy(); reject(new Error('Too large')); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  return http.createServer(async (req, res) => {
    if (!requestAuthorized(req, apiKey)) {
      res.writeHead(401, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const pathOnly = (req.url || '').split('?')[0];

    if (pathOnly === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        status: 'ok',
        server: MCP_SERVER_INFO,
        mcpMode: resolveMcpMode(),
        endpoints: ['/mcp', '/mcp/code', '/health'],
      }));
      return;
    }

    const isClassicMcp = pathOnly === '/mcp' || pathOnly === '/v1/mcp';
    const isCodeMcp = pathOnly === '/mcp/code' || pathOnly === '/v1/mcp/code';

    if (isClassicMcp || isCodeMcp) {
      const messageMode = isCodeMcp ? 'code' : resolveMcpMode();

      if (req.method === 'GET') {
        const sessionId = Math.random().toString(36).slice(2);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'X-Session-Id': sessionId,
          'X-MCP-Mode': messageMode,
        });
        res.write(`data: ${JSON.stringify({ type: 'session', sessionId, mode: messageMode })}\n\n`);
        sseClients.set(sessionId, res);
        req.on('close', () => sseClients.delete(sessionId));
        return;
      }

      if (req.method === 'POST') {
        try {
          const body = await collectBody(req);
          const msg = JSON.parse(body);
          const response = await handleMessage(msg, { mode: messageMode });

          if (response) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(response));
          } else {
            res.writeHead(202);
            res.end();
          }
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(makeError(null, -32700, `Parse error: ${err.message}`)));
        }
        return;
      }
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });
}

module.exports = {
  handleTool,
  handleMessage,
  createMcpHttpServer,
  mcpApiKeyConfigured,
  apiKeyMatches,
  MIN_MCP_API_KEY_LENGTH,
  MCP_CONFIG_EXIT,
  TOOLS,
  CODE_MODE_TOOLS,
  resolveMcpMode,
  toolsForMode,
  createBeaconSdk,
};

// Tests require this file. Only the CLI process should listen on stdio or HTTP.
function startMcpServer() {
  if (require.main !== module) return;

  // ---------------------------------------------------------------------------
  // Transport selection: --http or MCP_TRANSPORT=http → Streamable HTTP
  //                      otherwise → stdio (default, local process, no API key)
  // Tool mode: MCP_MODE=classic|code|both, or --code-mode (forces code)
  // ---------------------------------------------------------------------------

  const USE_HTTP = process.argv.includes('--http') || process.env.MCP_TRANSPORT === 'http';
  const MCP_MODE = resolveMcpMode();

  if (USE_HTTP) {
    const MCP_PORT = parseInt(process.env.MCP_PORT || '3001', 10);
    const mcpHttpServer = createMcpHttpServer();
    if (!mcpHttpServer) {
      log(`ERROR: HTTP transport requires MCP_API_KEY of at least ${MIN_MCP_API_KEY_LENGTH} characters. Refusing to listen.`);
      process.exit(MCP_CONFIG_EXIT);
    }

    mcpHttpServer.listen(MCP_PORT, () => {
      log(`Beacon MCP server (HTTP) listening on port ${MCP_PORT}`);
      log(`MCP mode for /mcp: ${MCP_MODE} (/mcp/code is always Code Mode)`);
      log('Endpoints: POST /mcp, POST /mcp/code, GET /mcp (SSE), GET /health');
      log(`HA URL: ${HA_URL}`);
      log(`Token: ${SUPERVISOR_TOKEN ? 'configured' : 'NOT configured'}`);
      log('API key: required');
    });

  } else {
    // ─── stdio transport (default) ───────────────────────────────────────────

    function send(obj) {
      const json = JSON.stringify(obj);
      process.stdout.write(json + '\n');
    }

    const rl = readline.createInterface({ input: process.stdin, terminal: false });

    let buffer = '';

    rl.on('line', async (line) => {
      buffer += line;

      // Try to parse — MCP messages are one JSON object per line
      let msg;
      try {
        msg = JSON.parse(buffer);
        buffer = '';
      } catch {
        // Incomplete JSON — accumulate more lines
        return;
      }

      try {
        const response = await handleMessage(msg, { mode: MCP_MODE });
        if (response) {
          send(response);
        }
      } catch (err) {
        log('Unhandled error:', err.message);
        if (msg.id != null) {
          send(makeError(msg.id, -32603, `Internal error: ${err.message}`));
        }
      }
    });

    rl.on('close', () => {
      log('stdin closed, shutting down');
      process.exit(0);
    });

    log(`Beacon MCP server (stdio) started in ${MCP_MODE} mode`);
    log(`HA URL: ${HA_URL}`);
    log(`Token: ${SUPERVISOR_TOKEN ? 'configured' : 'NOT configured'}`);
  }

  // Prevent unhandled rejections from crashing the server
  process.on('unhandledRejection', (err) => {
    log('Unhandled rejection:', err?.message || err);
  });
}

startMcpServer();
