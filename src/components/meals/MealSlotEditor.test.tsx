import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { formatMealEditorDay, MealSlotEditor } from './MealSlotEditor';

describe('MealSlotEditor', () => {
  it('formats the weekday heading without UTC date drift', () => {
    expect(formatMealEditorDay('2026-12-22', 'en-US')).toBe('Tuesday');
  });

  it('shows which day and meal slot is being edited', () => {
    render(
      <MealSlotEditor
        date="2026-12-22"
        mealType="dinner"
        recipes={[]}
        onSave={vi.fn()}
        onSaveRecipe={vi.fn()}
        onAddIngredients={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('TuesdayDinner');
    expect(screen.getByText('Tuesday')).toBeInTheDocument();
    expect(screen.getByText('Dinner')).toBeInTheDocument();
  });
});
