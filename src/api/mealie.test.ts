import { describe, expect, it } from 'vitest';
import {
  coerceMealieEntry,
  coerceMealieStatus,
  filterMealieDuplicates,
  mealieEntryCoversDay,
  mealieMealDuplicatesBeaconMeal,
  normalizeMealTitle,
} from './mealie';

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

describe('Mealie duplicate meals', () => {
  const beaconDinner = { date: '2026-12-01', meal_type: 'Dinner', name: 'Tacos' };
  const mealieDinner = { date: '2026-12-01', meal_type: 'Dinner', name: '  TACOS  ' };
  const mealieLunch = { date: '2026-12-01', meal_type: 'Lunch', name: 'Tacos' };
  const mealieSoup = { date: '2026-12-01', meal_type: 'Dinner', name: 'Soup' };
  const mealieNextDay = { date: '2026-12-02', meal_type: 'Dinner', name: 'Tacos' };

  it('normalizes titles by trimming and ignoring case', () => {
    expect(normalizeMealTitle('  Tacos ')).toBe('tacos');
    expect(normalizeMealTitle('TACOS')).toBe('tacos');
  });

  it('treats the same title on the same day and slot as a duplicate', () => {
    expect(mealieMealDuplicatesBeaconMeal(mealieDinner, beaconDinner, '2026-12-01')).toBe(true);
  });

  it('keeps a matching title in a different slot, a different title, and the same title on another date', () => {
    expect(mealieMealDuplicatesBeaconMeal(mealieLunch, beaconDinner, '2026-12-01')).toBe(false);
    expect(mealieMealDuplicatesBeaconMeal(mealieSoup, beaconDinner, '2026-12-01')).toBe(false);
    expect(mealieMealDuplicatesBeaconMeal(mealieNextDay, beaconDinner, '2026-12-02')).toBe(false);
  });

  it('matches on title and date when a meal slot is missing', () => {
    expect(mealieMealDuplicatesBeaconMeal(
      { date: '2026-12-01', name: 'Tacos' },
      { date: '2026-12-01', name: ' tacos ' },
      '2026-12-01',
    )).toBe(true);
  });

  it('keeps both meals when skip duplicates is off', () => {
    expect(filterMealieDuplicates(
      [mealieDinner, mealieSoup],
      [beaconDinner],
      '2026-12-01',
      false,
    )).toEqual([mealieDinner, mealieSoup]);
  });

  it('skips case- and whitespace-insensitive duplicates on the same date when the toggle is on', () => {
    expect(filterMealieDuplicates(
      [mealieDinner, mealieLunch, mealieSoup, mealieNextDay],
      [beaconDinner],
      '2026-12-01',
      true,
    )).toEqual([mealieLunch, mealieSoup, mealieNextDay]);
  });

  it('hides a spanning Mealie row only on the day Beacon already has that meal', () => {
    const spanning = { date: '2026-12-01', endDate: '2026-12-03', meal_type: 'Dinner', name: 'Tacos' };
    expect(filterMealieDuplicates([spanning], [beaconDinner], '2026-12-01', true)).toEqual([]);
    expect(filterMealieDuplicates([spanning], [beaconDinner], '2026-12-02', true)).toEqual([spanning]);
  });
});
