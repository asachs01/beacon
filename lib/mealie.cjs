'use strict';

/**
 * Read-only Mealie meal plan client.
 *
 * The API token stays in this process. Callers must not log it, put it on a
 * URL, or copy it into a response. Mealie's current meal plan (mealie-next)
 * is GET /api/households/mealplans?start_date&end_date&page&perPage, with
 * include_week_entries=true so week-long entries are not dropped. A 404 on
 * that path falls back to the v1 groups path. JSON fields are the camelCase
 * names Mealie publishes: entryType, date, endDate, title, recipe.name,
 * recipe.slug. The recipe page is /g/{groupSlug}/r/{recipeSlug}; groupSlug
 * comes from GET /api/users/self (groupSlug), not from groupId.
 */

const http = require('http');
const https = require('https');
const crypto = require('crypto');

const CACHE_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_RANGE_DAYS = 62;
const MAX_PAGES = 10;
const MAX_REDIRECTS = 3;
const PER_PAGE = 100;
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;

const MESSAGES = {
  invalid_url: 'Mealie URL must start with http:// or https://',
  unauthorized: 'Mealie refused the request',
  timeout: 'Mealie did not respond',
  network: 'Mealie did not respond',
  response_too_large: 'Mealie response was too large',
  redirect: 'Mealie redirected to another host',
  upstream: 'Mealie meal plan could not be read',
  invalid_json: 'Mealie meal plan could not be read',
};

function coded(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

function isRealDate(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year
    && utc.getUTCMonth() === month - 1
    && utc.getUTCDate() === day;
}

function utcDayNumber(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

/**
 * Strict YYYY-MM-DD range. The stored meal date is not rewritten here.
 * The span limit only rejects an oversized query.
 */
function validateMealPlanRange(start, end) {
  if (!isRealDate(start) || !isRealDate(end)) return { ok: false, error: 'invalid_date' };
  if (start > end) return { ok: false, error: 'invalid_range' };
  if (utcDayNumber(end) - utcDayNumber(start) > MAX_RANGE_DAYS - 1) {
    return { ok: false, error: 'invalid_range' };
  }
  return { ok: true };
}

function parseBaseUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  url.search = '';
  url.hash = '';
  const path = url.pathname.replace(/\/+$/, '');
  const base = `${url.origin}${path === '/' ? '' : path}`;
  return base;
}

function readMealieConfig(env = {}) {
  const urlRaw = typeof env.MEALIE_URL === 'string' ? env.MEALIE_URL.trim() : '';
  const token = typeof env.MEALIE_TOKEN === 'string' ? env.MEALIE_TOKEN.trim() : '';
  const base = urlRaw ? parseBaseUrl(urlRaw) : '';
  const embedsSecret = Boolean(base && token.length >= 8 && base.includes(token));
  return {
    configured: Boolean(urlRaw && token),
    urlOk: Boolean(base) && !embedsSecret,
    base: base && !embedsSecret ? base : '',
    token,
  };
}

function mapEntryType(entryType) {
  const key = typeof entryType === 'string' ? entryType.trim().toLowerCase() : '';
  if (key === 'breakfast') return 'Breakfast';
  if (key === 'lunch') return 'Lunch';
  if (key === 'dinner') return 'Dinner';
  return 'Snack';
}

function clip(value) {
  return value.length > 500 ? value.slice(0, 500) : value;
}

function mealName(entry) {
  const recipe = entry.recipe;
  if (recipe && typeof recipe === 'object' && typeof recipe.name === 'string' && recipe.name.trim()) {
    return clip(recipe.name.trim());
  }
  if (typeof entry.title === 'string' && entry.title.trim()) return clip(entry.title.trim());
  return '';
}

function recipeSlugOf(entry) {
  const recipe = entry.recipe;
  if (!recipe || typeof recipe !== 'object' || typeof recipe.slug !== 'string') return '';
  const slug = recipe.slug.trim();
  return SLUG_RE.test(slug) ? slug : '';
}

/** Mealie v2 recipe page. Omitted unless both slugs are safe path segments. */
function mealieRecipeUrl(baseUrl, groupSlug, recipeSlug) {
  if (!baseUrl || !SLUG_RE.test(groupSlug || '') || !SLUG_RE.test(recipeSlug || '')) return undefined;
  return `${baseUrl}/g/${encodeURIComponent(groupSlug)}/r/${encodeURIComponent(recipeSlug)}`;
}

function calendarDate(value) {
  return isRealDate(value) ? value : null;
}

function mapMealieEntry(entry, options = {}) {
  if (!entry || typeof entry !== 'object') return null;
  const date = calendarDate(entry.date);
  if (!date) return null;
  const name = mealName(entry);
  if (!name) return null;
  const meal_type = mapEntryType(entry.entryType ?? entry.entry_type);
  const mapped = { date, meal_type, name };
  const endDate = calendarDate(entry.endDate ?? entry.end_date);
  if (endDate && endDate > date) mapped.endDate = endDate;
  const slug = recipeSlugOf(entry);
  const mealieUrl = slug ? mealieRecipeUrl(options.baseUrl, options.groupSlug, slug) : undefined;
  if (mealieUrl) mapped.mealie_url = mealieUrl;
  return mapped;
}

/**
 * Follow a redirect only when the next URL has the same origin: scheme, host,
 * and port. A different host, an https-to-http downgrade, or a port change
 * would send the Mealie bearer token somewhere else or in cleartext.
 */
function resolveSameHostRedirect(currentUrl, location) {
  if (!location || typeof location !== 'string') return { ok: false, error: 'redirect' };
  let current;
  let next;
  try {
    current = new URL(currentUrl);
    next = new URL(location, current);
  } catch {
    return { ok: false, error: 'redirect' };
  }
  if (next.username || next.password) return { ok: false, error: 'redirect' };
  if (next.protocol !== 'http:' && next.protocol !== 'https:') return { ok: false, error: 'redirect' };
  if (next.origin !== current.origin) return { ok: false, error: 'redirect' };
  next.username = '';
  next.password = '';
  return { ok: true, url: next.toString() };
}

function withTimeout(promise, ms) {
  let settled = false;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(coded('timeout'));
    }, ms);
    promise.then((value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    }, (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const code = err && MESSAGES[err.code] ? err.code : 'network';
      reject(coded(code));
    });
  });
}

function requestOnce(targetUrl, { token, timeoutMs, maxBytes }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    let url;
    try {
      url = new URL(targetUrl);
    } catch {
      finish(reject, coded('network'));
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      finish(reject, coded('invalid_url'));
      return;
    }
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      timeout: timeoutMs,
    }, (res) => {
      const failSize = () => {
        res.resume();
        req.destroy();
        finish(reject, coded('response_too_large'));
      };
      const declared = Number(res.headers['content-length']);
      if (Number.isFinite(declared) && declared > maxBytes) {
        failSize();
        return;
      }
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          failSize();
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        finish(resolve, {
          status: res.statusCode || 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on('timeout', () => {
      req.destroy();
      finish(reject, coded('timeout'));
    });
    req.on('error', () => {
      finish(reject, coded('network'));
    });
    req.end();
  });
}

async function defaultRequest(targetUrl, options) {
  let current = targetUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await requestOnce(current, options);
    if (response.status < 300 || response.status >= 400) return response;
    const next = resolveSameHostRedirect(current, response.headers.location);
    if (!next.ok) throw coded('redirect');
    current = next.url;
  }
  throw coded('redirect');
}

function mealPlanUrl(base, scope, start, end, page) {
  const params = new URLSearchParams({
    start_date: start,
    end_date: end,
    page: String(page),
    perPage: String(PER_PAGE),
    include_week_entries: 'true',
  });
  return `${base}/api/${scope}/mealplans?${params.toString()}`;
}

function itemsOf(body) {
  if (Array.isArray(body)) return body;
  if (body && typeof body === 'object' && Array.isArray(body.items)) return body.items;
  return null;
}

function totalPagesOf(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 1;
  const raw = body.totalPages ?? body.total_pages;
  const total = Number(raw);
  if (!Number.isFinite(total) || total < 1) return 1;
  return Math.min(Math.floor(total), MAX_PAGES);
}

function asBuffer(body) {
  if (Buffer.isBuffer(body)) return body;
  if (typeof body === 'string') return Buffer.from(body);
  return Buffer.alloc(0);
}

function createMealieService(options = {}) {
  const env = options.env || process.env;
  const request = options.request || defaultRequest;
  const now = options.now || (() => Date.now());
  const timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
  const cache = options.cache || new Map();
  const state = {
    lastSyncAt: null,
    lastError: null,
    lastOk: false,
  };

  async function call(url, token) {
    const response = await withTimeout(request(url, {
      token,
      timeoutMs,
      maxBytes: MAX_BODY_BYTES,
    }), timeoutMs);
    const body = asBuffer(response && response.body);
    if (body.length > MAX_BODY_BYTES) throw coded('response_too_large');
    let json = null;
    if (body.length) {
      try {
        json = JSON.parse(body.toString('utf8'));
      } catch {
        json = null;
      }
    }
    return { status: response && response.status, json };
  }

  async function fetchPages(cfg, scope, start, end) {
    const items = [];
    let total = 1;
    for (let page = 1; page <= total; page += 1) {
      const response = await call(mealPlanUrl(cfg.base, scope, start, end, page), cfg.token);
      if (page === 1 && scope === 'households' && response.status === 404) {
        return { fallback: true, items: [] };
      }
      if (response.status === 401 || response.status === 403) throw coded('unauthorized');
      if (response.status !== 200) throw coded('upstream');
      const pageItems = itemsOf(response.json);
      if (!pageItems) throw coded('invalid_json');
      items.push(...pageItems);
      total = totalPagesOf(response.json);
      if (pageItems.length < PER_PAGE) break;
    }
    return { fallback: false, items };
  }

  async function fetchGroupSlug(cfg, items) {
    const needsSlug = items.some((item) => recipeSlugOf(item));
    if (!needsSlug) return '';
    const response = await call(`${cfg.base}/api/users/self`, cfg.token);
    if (response.status === 404) return '';
    if (response.status === 401 || response.status === 403) throw coded('unauthorized');
    if (response.status !== 200 || !response.json || typeof response.json !== 'object') return '';
    const slug = response.json.groupSlug || response.json.group_slug || '';
    return typeof slug === 'string' && SLUG_RE.test(slug.trim()) ? slug.trim() : '';
  }

  function rememberSuccess(at) {
    state.lastOk = true;
    state.lastError = null;
    state.lastSyncAt = new Date(at).toISOString();
  }

  function rememberFailure(code) {
    state.lastOk = false;
    state.lastError = MESSAGES[code] || MESSAGES.upstream;
  }

  async function load(cfg, start, end) {
    const key = `${cfg.base}\n${start}\n${end}\n${crypto.createHash('sha256').update(cfg.token).digest('hex')}`;
    const hit = cache.get(key);
    const at = now();
    if (hit && at - hit.at < CACHE_MS) {
      rememberSuccess(hit.at);
      return hit.entries;
    }
    let page = await fetchPages(cfg, 'households', start, end);
    if (page.fallback) page = await fetchPages(cfg, 'groups', start, end);
    const groupSlug = await fetchGroupSlug(cfg, page.items);
    const entries = page.items
      .map((item) => mapMealieEntry(item, { baseUrl: cfg.base, groupSlug }))
      .filter(Boolean);
    cache.set(key, { at, entries });
    rememberSuccess(at);
    return entries;
  }

  function status() {
    const cfg = readMealieConfig(env);
    if (!cfg.configured) {
      return { configured: false, ok: false, lastSyncAt: null };
    }
    if (!cfg.urlOk) {
      return {
        configured: true,
        ok: false,
        lastSyncAt: state.lastSyncAt,
        error: MESSAGES.invalid_url,
      };
    }
    const body = {
      configured: true,
      ok: Boolean(state.lastOk && !state.lastError),
      lastSyncAt: state.lastSyncAt,
    };
    if (state.lastError) body.error = state.lastError;
    return body;
  }

  async function mealPlan(start, end) {
    const range = validateMealPlanRange(start, end);
    if (!range.ok) return { ok: false, status: 400, error: 'invalid_date' };
    const cfg = readMealieConfig(env);
    if (!cfg.configured) {
      return { ok: true, status: 200, configured: false, entries: [] };
    }
    if (!cfg.urlOk) {
      rememberFailure('invalid_url');
      return {
        ok: false,
        status: 502,
        error: 'mealie_unavailable',
        message: MESSAGES.invalid_url,
      };
    }
    try {
      const entries = await load(cfg, start, end);
      return { ok: true, status: 200, configured: true, entries };
    } catch (err) {
      const code = err && MESSAGES[err.code] ? err.code : 'upstream';
      rememberFailure(code);
      return {
        ok: false,
        status: 502,
        error: 'mealie_unavailable',
        message: MESSAGES[code] || MESSAGES.upstream,
      };
    }
  }

  return { status, mealPlan };
}

function writeJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function handleMealieHttp(req, res, service) {
  const pathname = (req.url || '/').split('?')[0];
  if (req.method !== 'GET') {
    writeJson(res, 405, { error: 'Method not allowed' });
    return Promise.resolve();
  }
  if (pathname === '/api/mealie/status') {
    writeJson(res, 200, service.status());
    return Promise.resolve();
  }
  if (pathname !== '/api/mealie/meal-plan') {
    writeJson(res, 404, { error: 'Not found' });
    return Promise.resolve();
  }
  let params;
  try {
    params = new URL(req.url, 'http://beacon.local').searchParams;
  } catch {
    writeJson(res, 400, { error: 'invalid_date' });
    return Promise.resolve();
  }
  if (params.getAll('start').length !== 1 || params.getAll('end').length !== 1) {
    writeJson(res, 400, { error: 'invalid_date' });
    return Promise.resolve();
  }
  return service.mealPlan(params.get('start'), params.get('end')).then((result) => {
    if (!result.ok) {
      const body = { error: result.error };
      if (result.message) body.message = result.message;
      writeJson(res, result.status, body);
      return;
    }
    writeJson(res, 200, { configured: result.configured, entries: result.entries });
  });
}

module.exports = {
  CACHE_MS,
  MAX_BODY_BYTES,
  MAX_RANGE_DAYS,
  MESSAGES,
  REQUEST_TIMEOUT_MS,
  createMealieService,
  defaultRequest,
  handleMealieHttp,
  mapMealieEntry,
  mealieRecipeUrl,
  readMealieConfig,
  resolveSameHostRedirect,
  validateMealPlanRange,
};
