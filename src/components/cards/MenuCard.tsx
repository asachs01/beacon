import { useState, type ReactNode } from 'react';
import { Apple, Moon, Sun, Sunrise } from 'lucide-react';
import { filterMealieDuplicates, mealieEntryCoversDay } from '../../api/mealie';
import { DashboardCardProps } from '../../types/dashboard-cards';
import { MealType } from '../../types/meals';
import { resolveMealTypeLabel, visibleMealTypes } from '../../meals/settings';
import { useTranslation } from '../../i18n';
import { MealSlotEditor } from '../meals/MealSlotEditor';
import { MealieMealRow } from '../meals/MealieMealRow';

const MEAL_ICONS: Record<MealType, ReactNode> = {
  Breakfast: <Sunrise size={18} strokeWidth={1.5} aria-hidden="true" />,
  Lunch: <Sun size={18} strokeWidth={1.5} aria-hidden="true" />,
  Dinner: <Moon size={18} strokeWidth={1.5} aria-hidden="true" />,
  Snack: <Apple size={18} strokeWidth={1.5} aria-hidden="true" />,
};

/** Sidebar "Menu" section — today's meal plan, including empty days. */
export function MenuCard({ context }: DashboardCardProps) {
  const { t } = useTranslation();
  const {
    todaysMenu,
    mealPlan,
    onPlanMeals,
    mealieMeals = [],
    mealieUnavailable = false,
    mealieSkipDuplicates = false,
    hiddenMenuMealTypes = [],
    mealTypeLabels,
  } = context;
  const [editing, setEditing] = useState<MealType | null>(null);
  const slots = visibleMealTypes(hiddenMenuMealTypes);

  const mealTypeLabel = (mealType: MealType) => resolveMealTypeLabel(
    mealType,
    mealTypeLabels,
    t(`meals.${mealType.toLowerCase()}` as 'meals.breakfast'),
  );

  return (
    <section className="dash-sidebar-section">
      <h3 className="dash-sidebar-heading">{t('dashboard.menu')}</h3>
      <ul className="dash-menu-list">
        {slots.map((mealType) => {
          const meal = todaysMenu.meals.find((entry) => entry.meal_type === mealType);
          const overlays = filterMealieDuplicates(
            mealieMeals.filter((entry) => (
              entry.meal_type === mealType && mealieEntryCoversDay(entry, todaysMenu.date)
            )),
            todaysMenu.meals,
            todaysMenu.date,
            mealieSkipDuplicates,
          );
          const open = editing === mealType;
          return (
            <li key={mealType} className="dash-menu-item">
              <button
                type="button"
                className="dash-menu-button"
                onClick={() => setEditing(open ? null : mealType)}
                aria-label={meal
                  ? `${t('meals.editMeal')} ${mealTypeLabel(mealType)} ${meal.name}`
                  : `${t('meals.addMeal')} ${mealTypeLabel(mealType)}`}
              >
                <span className="dash-menu-icon">{MEAL_ICONS[mealType]}</span>
                <span className="dash-menu-info">
                  <span className="dash-menu-type">{mealTypeLabel(mealType)}</span>
                  <span className={`dash-menu-name${meal ? '' : ' dash-menu-name--empty'}`}>
                    {meal?.name || t('meals.addMeal')}
                  </span>
                </span>
              </button>
              {overlays.map((overlay, index) => (
                <MealieMealRow
                  key={`${overlay.date}-${overlay.name}-${overlay.mealie_url ?? index}`}
                  name={overlay.name}
                  url={overlay.mealie_url}
                />
              ))}
              {open && mealPlan && (
                <MealSlotEditor
                  date={todaysMenu.date}
                  mealType={mealType}
                  mealTypeLabel={mealTypeLabel(mealType)}
                  entry={meal}
                  recipes={mealPlan.recipes}
                  onSave={mealPlan.upsertMeal}
                  onDelete={meal
                    ? () => mealPlan.deleteMeal({
                      date: todaysMenu.date,
                      meal_type: mealType,
                      id: meal.id,
                    })
                    : undefined}
                  onSaveRecipe={mealPlan.saveRecipe}
                  onAddIngredients={mealPlan.addIngredients}
                  onClose={() => setEditing(null)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {mealieUnavailable && (
        <p className="meals-mealie-note">{t('meals.mealieUnavailable')}</p>
      )}
      {onPlanMeals && (
        <button type="button" className="dash-menu-plan" onClick={onPlanMeals}>
          {t('meals.planWeek')}
        </button>
      )}
    </section>
  );
}
