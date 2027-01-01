import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DashboardCardContext } from '../../types/dashboard-cards';
import { MenuCard } from './MenuCard';

describe('MenuCard', () => {
  it('stays on screen and offers every meal when the day is empty', () => {
    render(
      <MenuCard
        config={{}}
        context={{
          todaysMenu: { date: '2026-11-20', meals: [] },
        } as DashboardCardContext}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Menu' })).toBeInTheDocument();
    expect(screen.getByText('Breakfast')).toBeInTheDocument();
    expect(screen.getByText('Lunch')).toBeInTheDocument();
    expect(screen.getByText('Dinner')).toBeInTheDocument();
    expect(screen.getByText('Snack')).toBeInTheDocument();
    expect(screen.getAllByText('Add meal')).toHaveLength(4);
  });

  it('hides Menu slots and uses custom labels (#399)', () => {
    render(
      <MenuCard
        config={{}}
        context={{
          todaysMenu: { date: '2026-11-20', meals: [] },
          hiddenMenuMealTypes: ['Breakfast', 'Snack'],
          mealTypeLabels: { Lunch: 'Déjeuner', Dinner: 'Souper' },
        } as DashboardCardContext}
      />,
    );

    expect(screen.queryByText('Breakfast')).toBeNull();
    expect(screen.queryByText('Snack')).toBeNull();
    expect(screen.getByText('Déjeuner')).toBeInTheDocument();
    expect(screen.getByText('Souper')).toBeInTheDocument();
    expect(screen.getAllByText('Add meal')).toHaveLength(2);
  });

  it('shows Mealie meals beside a Beacon meal and does not edit the Mealie row', async () => {
    const user = userEvent.setup();
    render(
      <MenuCard
        config={{}}
        context={{
          todaysMenu: {
            date: '2026-12-01',
            meals: [{ date: '2026-12-01', meal_type: 'Dinner', name: 'Beacon stew' }],
          },
          mealieMeals: [{
            date: '2026-12-01',
            meal_type: 'Dinner',
            name: 'Mealie tacos',
            mealie_url: 'https://mealie.example/g/home/r/tacos',
          }],
          mealPlan: {
            recipes: [],
            upsertMeal: async () => {},
            deleteMeal: async () => {},
            saveRecipe: async () => ({ id: 'br_x', name: 'x', ingredients: [] }),
            addIngredients: async () => {},
          },
        } as DashboardCardContext}
      />,
    );

    expect(screen.getByText('Beacon stew')).toBeInTheDocument();
    expect(screen.getByText('Mealie tacos')).toBeInTheDocument();
    expect(screen.getByText('Mealie')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Open in Mealie' });
    expect(link).toHaveAttribute('href', 'https://mealie.example/g/home/r/tacos');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    await user.click(screen.getByRole('button', { name: /Beacon stew/ }));
    expect(screen.getByLabelText('Meal name')).toHaveValue('Beacon stew');
    expect(screen.queryByDisplayValue('Mealie tacos')).not.toBeInTheDocument();
  });

  it('keeps a matching Mealie meal beside the Beacon meal when skip duplicates is off', () => {
    render(
      <MenuCard
        config={{}}
        context={{
          todaysMenu: {
            date: '2026-12-01',
            meals: [{ date: '2026-12-01', meal_type: 'Dinner', name: 'Tacos' }],
          },
          mealieMeals: [{
            date: '2026-12-01',
            meal_type: 'Dinner',
            name: ' tacos ',
          }],
          mealieSkipDuplicates: false,
        } as DashboardCardContext}
      />,
    );
    expect(screen.getByText('Tacos')).toBeInTheDocument();
    expect(screen.getByText('tacos')).toBeInTheDocument();
    expect(screen.getByText('Mealie')).toBeInTheDocument();
  });

  it('hides a matching Mealie meal when skip duplicates is on and keeps a different meal', () => {
    render(
      <MenuCard
        config={{}}
        context={{
          todaysMenu: {
            date: '2026-12-01',
            meals: [{ date: '2026-12-01', meal_type: 'Dinner', name: 'Tacos' }],
          },
          mealieMeals: [
            { date: '2026-12-01', meal_type: 'Dinner', name: ' TACOS ' },
            { date: '2026-12-01', meal_type: 'Lunch', name: 'Soup' },
          ],
          mealieSkipDuplicates: true,
        } as DashboardCardContext}
      />,
    );
    expect(screen.getByText('Tacos')).toBeInTheDocument();
    expect(screen.queryByText('TACOS')).not.toBeInTheDocument();
    expect(screen.getByText('Soup')).toBeInTheDocument();
    expect(screen.getByText('Mealie')).toBeInTheDocument();
  });

  it('notes when Mealie is unavailable without hiding Beacon meals', () => {
    render(
      <MenuCard
        config={{}}
        context={{
          todaysMenu: {
            date: '2026-12-01',
            meals: [{ date: '2026-12-01', meal_type: 'Lunch', name: 'Soup' }],
          },
          mealieUnavailable: true,
        } as DashboardCardContext}
      />,
    );
    expect(screen.getByText('Soup')).toBeInTheDocument();
    expect(screen.getByText('Mealie unavailable')).toBeInTheDocument();
  });
});
