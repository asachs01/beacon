import http from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  CACHE_MS,
  createMealieService,
  defaultRequest,
  mapMealieEntry,
  mealieRecipeUrl,
  readMealieConfig,
  resolveSameHostRedirect,
  validateMealPlanRange,
} from '../../lib/mealie.cjs';
import { buildRuntimeConfig, renderRuntimeConfig } from '../../lib/runtime-config.cjs';

const TOKEN = 'mealie-token-sentinel-do-not-leak';
const BASE = 'http://mealie.local:9925';

function recipe(name: string, slug: string) {
  return { name, slug, groupId: '11111111-2222-3333-4444-555555555555' };
}

function entry(overrides: Record<string, unknown> = {}) {
  return {
    date: '2026-12-01',
    entryType: 'dinner',
    title: 'Note title',
    text: 'note body',
    groupId: '11111111-2222-3333-4444-555555555555',
    recipe: null,
    ...overrides,
  };
}

describe('Mealie mapping', () => {
  it('maps breakfast, lunch, and dinner, and sends everything else to Snack', () => {
    const types: Array<[string, string]> = [
      ['breakfast', 'Breakfast'],
      ['Lunch', 'Lunch'],
      ['DINNER', 'Dinner'],
      ['side', 'Snack'],
      ['snack', 'Snack'],
      ['drink', 'Snack'],
      ['dessert', 'Snack'],
      ['brunch', 'Snack'],
      ['', 'Snack'],
    ];
    for (const [entryType, mealType] of types) {
      const mapped = mapMealieEntry(entry({ entryType, title: entryType || 'Untitled' }), {
        baseUrl: BASE,
        groupSlug: 'home',
      });
      expect(mapped?.meal_type).toBe(mealType);
    }
  });

  it('uses the recipe name, otherwise the entry title, and keeps the date verbatim', () => {
    const withRecipe = mapMealieEntry(entry({
      recipe: recipe('Tacos', 'tacos'),
      title: 'Tuesday note',
    }), { baseUrl: BASE, groupSlug: 'home' });
    expect(withRecipe).toMatchObject({
      date: '2026-12-01',
      meal_type: 'Dinner',
      name: 'Tacos',
      mealie_url: `${BASE}/g/home/r/tacos`,
    });

    const note = mapMealieEntry(entry({ recipe: null, title: '  Leftovers  ' }), {
      baseUrl: BASE,
      groupSlug: 'home',
    });
    expect(note).toEqual({ date: '2026-12-01', meal_type: 'Dinner', name: 'Leftovers' });
    expect(note).not.toHaveProperty('mealie_url');
  });

  it('omits the recipe link when there is no slug or no group slug', () => {
    expect(mealieRecipeUrl(BASE, 'home', 'tacos')).toBe(`${BASE}/g/home/r/tacos`);
    expect(mapMealieEntry(entry({ recipe: recipe('Tacos', 'tacos') }), { baseUrl: BASE })).not.toHaveProperty('mealie_url');
    expect(mapMealieEntry(entry({ recipe: { name: 'Tacos' } }), {
      baseUrl: BASE,
      groupSlug: 'home',
    })).not.toHaveProperty('mealie_url');
    expect(mapMealieEntry(entry({ title: '' }))).toBeNull();
    expect(mapMealieEntry(entry({ date: '2026-12-01T00:00:00Z' }))).toBeNull();
    expect(mapMealieEntry(entry({ date: '2026-02-31', title: 'Nope' }))).toBeNull();
  });

  it('keeps a later endDate and does not rewrite date', () => {
    const mapped = mapMealieEntry(entry({
      date: '2026-12-01',
      endDate: '2026-12-07',
      title: 'Soup week',
    }));
    expect(mapped).toEqual({
      date: '2026-12-01',
      endDate: '2026-12-07',
      meal_type: 'Dinner',
      name: 'Soup week',
    });
  });

  it('accepts the snake_case entry_type used by older responses', () => {
    const mapped = mapMealieEntry({
      date: '2026-12-03',
      entry_type: 'lunch',
      title: 'Salad',
    });
    expect(mapped).toMatchObject({ date: '2026-12-03', meal_type: 'Lunch', name: 'Salad' });
  });
});

describe('Mealie date validation', () => {
  it('rejects missing, impossible, reversed, and oversized ranges', () => {
    expect(validateMealPlanRange('2026-12-01', '2026-12-07').ok).toBe(true);
    expect(validateMealPlanRange('2026-13-01', '2026-12-07')).toMatchObject({ ok: false, error: 'invalid_date' });
    expect(validateMealPlanRange('2026-02-31', '2026-03-01')).toMatchObject({ ok: false, error: 'invalid_date' });
    expect(validateMealPlanRange('12-01-2026', '2026-12-07')).toMatchObject({ ok: false, error: 'invalid_date' });
    expect(validateMealPlanRange('2026-12-08', '2026-12-01')).toMatchObject({ ok: false, error: 'invalid_range' });
    expect(validateMealPlanRange('2026-01-01', '2026-04-01')).toMatchObject({ ok: false, error: 'invalid_range' });
    expect(validateMealPlanRange('2024-02-28', '2024-02-29').ok).toBe(true);
    expect(validateMealPlanRange('2026-02-28', '2026-02-29')).toMatchObject({ ok: false, error: 'invalid_date' });
  });
});

function jsonResponse(status: number, body: unknown) {
  return { status, headers: {}, body: JSON.stringify(body) };
}

describe('Mealie client', () => {
  it('falls back from the v2 households path to the v1 groups path on 404', async () => {
    const calls: string[] = [];
    const service = createMealieService({
      env: { MEALIE_URL: `${BASE}/`, MEALIE_TOKEN: TOKEN },
      now: () => 1_000,
      request: async (url: string, opts: { token: string }) => {
        calls.push(url);
        expect(opts.token).toBe(TOKEN);
        expect(url).not.toContain(TOKEN);
        if (url.includes('/api/households/mealplans')) return jsonResponse(404, { detail: 'not found' });
        if (url.includes('/api/groups/mealplans')) {
          return jsonResponse(200, {
            items: [entry({ recipe: recipe('Tacos', 'tacos'), title: 'ignored' })],
            totalPages: 1,
          });
        }
        if (url.endsWith('/api/users/self')) return jsonResponse(200, { groupSlug: 'home' });
        throw new Error(`unexpected ${url}`);
      },
    });

    const result = await service.mealPlan('2026-12-01', '2026-12-07');
    expect(result.ok).toBe(true);
    expect(result.entries).toEqual([{
      date: '2026-12-01',
      meal_type: 'Dinner',
      name: 'Tacos',
      mealie_url: `${BASE}/g/home/r/tacos`,
    }]);
    expect(calls.some((url) => url.includes('/api/households/mealplans'))).toBe(true);
    expect(calls.some((url) => url.includes('/api/groups/mealplans'))).toBe(true);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(service.status()).toMatchObject({ configured: true, ok: true });
    expect(JSON.stringify(service.status())).not.toContain(TOKEN);
  });

  it('does not fall back when Mealie refuses the token', async () => {
    const calls: string[] = [];
    const service = createMealieService({
      env: { MEALIE_URL: BASE, MEALIE_TOKEN: TOKEN },
      request: async (url: string) => {
        calls.push(url);
        return jsonResponse(401, { detail: TOKEN });
      },
    });
    const result = await service.mealPlan('2026-12-01', '2026-12-07');
    expect(result.ok).toBe(false);
    expect(result.status).toBe(502);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('/api/households/mealplans');
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(service.status().error).toBe('Mealie refused the request');
    expect(JSON.stringify(service.status())).not.toContain(TOKEN);
  });

  it('times out and reports a failure that does not include the token', async () => {
    const service = createMealieService({
      env: { MEALIE_URL: BASE, MEALIE_TOKEN: TOKEN },
      timeoutMs: 20,
      request: () => new Promise(() => {}),
    });
    const result = await service.mealPlan('2026-12-01', '2026-12-07');
    expect(result).toMatchObject({ ok: false, status: 502, error: 'mealie_unavailable' });
    expect(result.message).toBe('Mealie did not respond');
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it('hides upstream error text, including a message that is the token', async () => {
    const service = createMealieService({
      env: { MEALIE_URL: BASE, MEALIE_TOKEN: TOKEN },
      request: async () => {
        const err = new Error(TOKEN);
        throw err;
      },
    });
    const result = await service.mealPlan('2026-12-01', '2026-12-07');
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(result.message).toBe('Mealie did not respond');
  });

  it('does not call Mealie when it is not configured', async () => {
    let called = false;
    const service = createMealieService({
      env: { MEALIE_URL: '', MEALIE_TOKEN: '' },
      request: async () => {
        called = true;
        return jsonResponse(200, { items: [] });
      },
    });
    const result = await service.mealPlan('2026-12-01', '2026-12-07');
    expect(called).toBe(false);
    expect(result).toEqual({ ok: true, status: 200, configured: false, entries: [] });
    expect(service.status()).toEqual({ configured: false, ok: false, lastSyncAt: null });
  });

  it('caches a range for five minutes and refetches a different range', async () => {
    let calls = 0;
    let clock = 10_000;
    const service = createMealieService({
      env: { MEALIE_URL: BASE, MEALIE_TOKEN: TOKEN },
      now: () => clock,
      request: async (url: string) => {
        calls += 1;
        if (url.endsWith('/api/users/self')) return jsonResponse(200, { groupSlug: 'home' });
        return jsonResponse(200, { items: [entry({ title: 'Soup' })], totalPages: 1 });
      },
    });
    await service.mealPlan('2026-12-01', '2026-12-07');
    const afterFirst = calls;
    clock += 60_000;
    const cached = await service.mealPlan('2026-12-01', '2026-12-07');
    expect(calls).toBe(afterFirst);
    expect(cached.entries[0].name).toBe('Soup');
    clock += CACHE_MS;
    await service.mealPlan('2026-12-01', '2026-12-07');
    expect(calls).toBeGreaterThan(afterFirst);
    const beforeOther = calls;
    await service.mealPlan('2026-12-08', '2026-12-14');
    expect(calls).toBeGreaterThan(beforeOther);
  });

  it('reads a second page and stops when the page is short', async () => {
    const pages: number[] = [];
    const service = createMealieService({
      env: { MEALIE_URL: BASE, MEALIE_TOKEN: TOKEN },
      request: async (url: string) => {
        const page = Number(new URL(url).searchParams.get('page'));
        pages.push(page);
        if (page === 1) {
          return jsonResponse(200, {
            items: Array.from({ length: 100 }, (_, index) => entry({
              date: '2026-12-01',
              title: `Meal ${index}`,
              recipe: null,
            })),
            totalPages: 2,
          });
        }
        return jsonResponse(200, {
          items: [entry({ date: '2026-12-02', title: 'Last', recipe: null })],
          totalPages: 2,
        });
      },
    });
    const result = await service.mealPlan('2026-12-01', '2026-12-07');
    expect(pages).toEqual([1, 2]);
    expect(result.entries).toHaveLength(101);
    expect(result.entries.at(-1)).toMatchObject({ date: '2026-12-02', name: 'Last' });
  });

  it('rejects a base URL that is not http(s) or that embeds the token', async () => {
    expect(readMealieConfig({ MEALIE_URL: 'file:///tmp/mealie', MEALIE_TOKEN: TOKEN })).toMatchObject({
      configured: true,
      urlOk: false,
    });
    const embedded = createMealieService({
      env: { MEALIE_URL: `http://mealie.local/${TOKEN}`, MEALIE_TOKEN: TOKEN },
      request: async () => {
        throw new Error('should not be called');
      },
    });
    const result = await embedded.mealPlan('2026-12-01', '2026-12-07');
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(JSON.stringify(embedded.status())).not.toContain(TOKEN);
  });
});

describe('Mealie redirects and response cap', () => {
  it('refuses a redirect onto another host', () => {
    expect(resolveSameHostRedirect(`${BASE}/api/households/mealplans`, 'https://evil.example/steal')).toEqual({
      ok: false,
      error: 'redirect',
    });
  });

  it('follows a redirect only when the origin is unchanged', () => {
    const current = `${BASE}/api/households/mealplans`;
    expect(resolveSameHostRedirect(
      'https://mealie.local/api/households/mealplans',
      'http://mealie.local/api/households/mealplans',
    )).toEqual({ ok: false, error: 'redirect' });
    expect(resolveSameHostRedirect(current, 'http://mealie.local:9926/api/households/mealplans')).toEqual({
      ok: false,
      error: 'redirect',
    });
    expect(resolveSameHostRedirect(current, '/api/groups/mealplans')).toEqual({
      ok: true,
      url: `${BASE}/api/groups/mealplans`,
    });
  });

  it('does not follow an off-host redirect or read a huge body', async () => {
    const seen: string[] = [];
    const server = http.createServer((req, res) => {
      seen.push(req.url || '');
      expect(req.headers.authorization).toBe(`Bearer ${TOKEN}`);
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: 'http://evil.example/steal' });
        res.end();
        return;
      }
      if (req.url === '/huge') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': String(2 * 1024 * 1024) });
        res.end('{"items":[]}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"items":[]}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('no port');
    const url = `http://127.0.0.1:${address.port}`;
    try {
      await expect(defaultRequest(`${url}/redirect`, {
        token: TOKEN,
        timeoutMs: 2000,
        maxBytes: 1024,
      })).rejects.toMatchObject({ code: 'redirect' });
      expect(seen).toEqual(['/redirect']);
      await expect(defaultRequest(`${url}/huge`, {
        token: TOKEN,
        timeoutMs: 2000,
        maxBytes: 1024,
      })).rejects.toMatchObject({ code: 'response_too_large' });
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });
});

describe('Mealie token stays out of runtime config', () => {
  it('does not copy the token or URL into buildRuntimeConfig or runtime-config.js', () => {
    const env = {
      FAMILY_NAME: 'Adams',
      THEME: 'skylight',
      AUTO_DARK_MODE: 'true',
      MEALIE_URL: `http://mealie.local/${TOKEN}`,
      MEALIE_TOKEN: TOKEN,
      HA_TOKEN: TOKEN,
    };
    const full = buildRuntimeConfig(env);
    const script = renderRuntimeConfig(env);
    expect(full).not.toHaveProperty('mealie_token');
    expect(full).not.toHaveProperty('mealie_url');
    expect(JSON.stringify(full)).not.toContain(TOKEN);
    expect(script).not.toContain(TOKEN);
    expect(script).not.toContain('mealie');
  });
});
