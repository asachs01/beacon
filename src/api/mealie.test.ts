import { describe, expect, it } from 'vitest';
import { coerceMealieEntry, coerceMealieStatus, mealieEntryCoversDay } from './mealie';

const TOKEN = 'mealie-token-sentinel-do-not-leak';

describe('mealie client helpers', () => {
  it('covers a single day and a week range without rewriting the date', () => {
    expect(mealieEntryCoversDay({ date: '2026-12-03' }, '2026-12-03')).toBe(true);
    expect(mealieEntryCoversDay({ date: '2026-12-03' }, '2026-12-04')).toBe(false);
    expect(mealieEntryCoversDay({ date: '2026-12-01', endDate: '2026-12-07' }, '2026-12-07')).toBe(true);
    expect(mealieEntryCoversDay({ date: '2026-12-01', endDate: '2026-12-07' }, '2026-12-08')).toBe(false);
  });

  it('drops anything that is not a meal, including a token field', () => {
    const entry = coerceMealieEntry({
      date: '2026-12-01',
      meal_type: 'Dinner',
      name: 'Tacos',
      mealie_url: 'https://mealie.example/g/home/r/tacos',
      mealie_token: TOKEN,
      token: TOKEN,
    });
    expect(entry).toEqual({
      date: '2026-12-01',
      meal_type: 'Dinner',
      name: 'Tacos',
      mealie_url: 'https://mealie.example/g/home/r/tacos',
    });
    expect(JSON.stringify(entry)).not.toContain(TOKEN);

    const status = coerceMealieStatus({
      configured: true,
      ok: false,
      lastSyncAt: null,
      error: 'Mealie refused the request',
      mealie_token: TOKEN,
    });
    expect(status).toEqual({
      configured: true,
      ok: false,
      lastSyncAt: null,
      error: 'Mealie refused the request',
    });
    expect(JSON.stringify(status)).not.toContain(TOKEN);
    expect(coerceMealieStatus({
      configured: true,
      ok: false,
      lastSyncAt: null,
      error: `bearer ${TOKEN}`,
    })?.error).toBeUndefined();
  });
});
