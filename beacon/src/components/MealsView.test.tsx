import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MealsView } from './MealsView';

vi.mock('../hooks/useMealPlans', () => ({
  useMealPlans: () => ({
    entries: [],
    recipes: [],
    upsertMeal: vi.fn(),
    deleteMeal: vi.fn(),
    saveRecipe: vi.fn(),
  }),
}));

vi.mock('../hooks/useMealieMeals', () => ({
  useMealieMeals: () => ({ entries: [], unavailable: false }),
}));

describe('MealsView slot visibility (#399)', () => {
  it('hides page slots independently and shows custom labels', () => {
    render(
      <MealsView
        hiddenMealsPageMealTypes={['Snack', 'Dinner']}
        mealTypeLabels={{ Breakfast: 'Déjeuner', Lunch: 'Dîner' }}
      />,
    );

    expect(screen.getByRole('rowheader', { name: 'Déjeuner' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Dîner' })).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: 'Dinner' })).toBeNull();
    expect(screen.queryByRole('rowheader', { name: 'Snack' })).toBeNull();
  });
});
