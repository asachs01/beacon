import { describe, expect, it } from 'vitest';
import {
  normalizeHiddenMealTypes,
  normalizeMealTypeLabels,
  resolveMealTypeLabel,
  visibleMealTypes,
} from './settings';

describe('meal slot settings (#399)', () => {
  it('normalizes hidden lists to known MealType ids only', () => {
    expect(normalizeHiddenMealTypes(['Snack', 'Snack', 'Nope', 'Breakfast'])).toEqual([
      'Snack',
      'Breakfast',
    ]);
    expect(normalizeHiddenMealTypes(undefined)).toEqual([]);
  });

  it('trims and caps custom labels', () => {
    expect(normalizeMealTypeLabels({
      Breakfast: '  Déjeuner  ',
      Lunch: '',
      Dinner: 'x'.repeat(50),
      Extra: 'ignore',
    })).toEqual({
      Breakfast: 'Déjeuner',
      Dinner: 'x'.repeat(40),
    });
  });

  it('filters visible slots and resolves labels with i18n fallback', () => {
    expect(visibleMealTypes(['Breakfast', 'Snack'])).toEqual(['Lunch', 'Dinner']);
    expect(resolveMealTypeLabel('Breakfast', { Breakfast: 'Déjeuner' }, 'Breakfast')).toBe('Déjeuner');
    expect(resolveMealTypeLabel('Lunch', {}, 'Lunch')).toBe('Lunch');
  });
});
