import { useEffect, useState, useMemo, useCallback } from 'react';
import { isSameDay, startOfDay, addDays, parseISO } from 'date-fns';
import { useLocalCalendarDay, useTickingNow } from '../hooks/useLocalCalendarDay';
import { CalendarEvent, WeatherData } from '../types';
import { Chore, FamilyMember } from '../types/family';
import { useFamilyEvents } from '../hooks/useFamilyEvents';
import { localDayKey } from '../api/date-keys';
import { useMealPlans } from '../hooks/useMealPlans';
import { useMealieMeals } from '../hooks/useMealieMeals';
import { useDashboardLayout } from '../hooks/useDashboardLayout';
import { cardRegistry } from './cards/registry';
import { DashboardRegionEditor } from './cards/DashboardRegionEditor';
import { DashboardGridStack } from './cards/DashboardGridStack';
import { DashboardViewTabs } from './cards/DashboardViewTabs';
import { ClockWeatherCard } from './cards/ClockWeatherCard';
import { FamilyCalendarCard } from './cards/FamilyCalendarCard';
import { AgendaTodayCard } from './cards/AgendaTodayCard';
import { AgendaWeekCard } from './cards/AgendaWeekCard';
import { MenuCard } from './cards/MenuCard';
import { TasksCard } from './cards/TasksCard';
import { GrocyExpiringCard, GrocyMissingCard } from './cards/GrocyStatusCard';
import type { TaskmateUser } from '../types/taskmate';
import { DashboardCard, DashboardCardContext, DashboardRegionLayout, TodoItem } from '../types/dashboard-cards';
import { useTranslation } from '../i18n';
import { addIngredientsToGroceryList } from '../api/grocery-write';
import type { HomeSensorPick } from '../home-sensors/types';
import { verifyFamilyPin } from '../api/verify-pin';
import type { PinLockout } from '../display/hidden-gesture';
import { pinLockoutMessage } from '../display/pin-lockout';
import {
  dashboardEditPinRequired,
  dashboardEditVisible,
  type DashboardEditAccess,
} from '../display/dashboard-edit-access';

export type { TodoItem } from '../types/dashboard-cards';

interface DashboardViewProps {
  events: CalendarEvent[];
  weather: WeatherData | null;
  chores: Chore[];
  completedChoreIds: Set<string>;
  onToggleChore: (choreId: string) => void;
  guestCheckedChoreIds?: ReadonlySet<string>;
  todoItems?: TodoItem[];
  onToggleTodo?: (uid: string, currentStatus: string, listId?: string) => void;
  onWeatherClick?: () => void;
  onEventClick?: (event: CalendarEvent) => void;
  members?: FamilyMember[];
  taskmateUsers?: TaskmateUser[];
  layout?: 'default' | 'classic' | 'compact';
  advancedDashboard?: boolean;
  /**
   * Settings → Appearance → Hide Sidebar. On removes the dashboard's right
   * sidebar (Menu, Tasks and shopping cards) from every layout, normal and
   * advanced alike.
   */
  hideDashboardSidebar?: boolean;
  /**
   * Settings → Appearance → Edit Dashboard access (#385). Guest mode always
   * hides the button regardless of this value.
   */
  dashboardEditAccess?: DashboardEditAccess;
  timeFormat: '12h' | '24h';
  selectedDate: Date;
  onSelectedDateChange: (date: Date) => void;
  /** Selected day is not in the fetched window yet. */
  eventsLoading?: boolean;
  isDayLoaded?: (day: Date) => boolean;
  onPlanMeals?: () => void;
  groceryListId?: string;
  grocyExpiringEnabled?: boolean;
  grocyMissingEnabled?: boolean;
  guestActive?: boolean;
  homeSensorsEnabled?: boolean;
  homeSensors?: HomeSensorPick[];
  /** Settings → Integrations → Grocy. The shopping card reads this from context. */
  grocyEnabled?: boolean;
  /** Home Assistant connection for the shopping card's Grocy list. */
  connected?: boolean;
  /** Settings → Integrations → Mealie. Hide Mealie rows that duplicate a Beacon meal. */
  mealieSkipDuplicates?: boolean;
  /** MealType ids omitted from the Menu card (#399). */
  hiddenMenuMealTypes?: import('../types/meals').MealType[];
  /** Optional display names for meal slots (#399). */
  mealTypeLabels?: Partial<Record<import('../types/meals').MealType, string>>;
  /** Open a temporary personal focus session (#422). */
  onOpenPersonalFocus?: (memberId: string) => void;
  personalFocusEnabled?: boolean;
}

function EditDashboardToggle({
  editMode,
  onEditMode,
  access,
  guestActive,
  members,
}: {
  editMode: boolean;
  onEditMode: (next: boolean) => void;
  access: DashboardEditAccess;
  guestActive: boolean;
  members: FamilyMember[];
}) {
  const { t } = useTranslation();
  const [pinOpen, setPinOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState(false);
  const [pinUnreachable, setPinUnreachable] = useState(false);
  const [pinLocked, setPinLocked] = useState<PinLockout | null>(null);

  if (!dashboardEditVisible(access, guestActive)) return null;

  const requestEdit = () => {
    if (editMode) {
      onEditMode(false);
      return;
    }
    if (!dashboardEditPinRequired(access, members)) {
      onEditMode(true);
      return;
    }
    setPin('');
    setPinError(false);
    setPinUnreachable(false);
    setPinLocked(null);
    setPinOpen(true);
  };

  const submitPin = (value: string) => {
    void verifyFamilyPin(value).then((result) => {
      if (result.status === 'unreachable') {
        setPin('');
        setPinError(false);
        setPinLocked(null);
        setPinUnreachable(true);
        return;
      }
      if (result.status === 'locked') {
        setPin('');
        setPinError(false);
        setPinUnreachable(false);
        setPinLocked({ retryAfter: result.retryAfter });
        return;
      }
      if (result.status !== 'accepted') {
        setPin('');
        setPinUnreachable(false);
        setPinLocked(null);
        setPinError(true);
        return;
      }
      setPinOpen(false);
      setPin('');
      setPinUnreachable(false);
      setPinLocked(null);
      onEditMode(true);
    });
  };

  return (
    <>
      <button type="button" className="dash-edit-toggle" onClick={requestEdit}>
        {editMode ? t('common.done') : t('dashboard.editDashboard')}
      </button>
      {pinOpen && (
        <div className="kiosk-reveal-backdrop">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-edit-pin-title"
            className="kiosk-reveal-dialog"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              submitPin(pin);
            }}
          >
            <h2 id="dashboard-edit-pin-title" className="kiosk-reveal-title">{t('gesture.pinTitle')}</h2>
            <p className="kiosk-reveal-copy">{t('dashboard.editPinPrompt')}</p>
            <label className="kiosk-reveal-label" htmlFor="dashboard-edit-pin">{t('gesture.pinLabel')}</label>
            <input
              id="dashboard-edit-pin"
              className="settings-input"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              aria-invalid={pinError || pinUnreachable || pinLocked != null || undefined}
              onChange={(event) => {
                setPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                if (pinError) setPinError(false);
                if (pinUnreachable) setPinUnreachable(false);
                if (pinLocked) setPinLocked(null);
              }}
            />
            {pinUnreachable && (
              <p className="kiosk-reveal-error" role="alert">{t('gesture.pinUnreachable')}</p>
            )}
            {pinLocked && <p className="kiosk-reveal-error" role="alert">{pinLockoutMessage(pinLocked, t)}</p>}
            {pinError && <p className="kiosk-reveal-error" role="alert">{t('gesture.pinError')}</p>}
            <div className="kiosk-reveal-actions">
              <button type="button" className="settings-btn" onClick={() => setPinOpen(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="settings-btn settings-btn--primary">{t('gesture.continue')}</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

function GrocySidebarCards({ expiring, missing }: { expiring: boolean; missing: boolean }) {
  if (!expiring && !missing) return null;
  return (
    <>
      <GrocyExpiringCard enabled={expiring} />
      <GrocyMissingCard enabled={missing} />
    </>
  );
}

function renderCard(card: DashboardCard, context: DashboardCardContext) {
  const definition = cardRegistry[card.type];
  if (!definition) return null;
  const Component = definition.component;
  return <Component key={card.id} config={card.config} context={context} />;
}

export function DashboardView({
  events,
  weather,
  chores,
  completedChoreIds,
  onToggleChore,
  guestCheckedChoreIds,
  todoItems = [],
  onToggleTodo,
  onWeatherClick,
  onEventClick,
  members = [],
  taskmateUsers = [],
  layout = 'default',
  advancedDashboard = false,
  hideDashboardSidebar = false,
  dashboardEditAccess = 'open',
  timeFormat,
  selectedDate,
  onSelectedDateChange,
  eventsLoading = false,
  isDayLoaded,
  onPlanMeals,
  groceryListId = 'beacon-shopping',
  grocyExpiringEnabled = false,
  grocyMissingEnabled = false,
  guestActive = false,
  homeSensorsEnabled = false,
  homeSensors = [],
  grocyEnabled = false,
  connected = false,
  mealieSkipDuplicates = false,
  hiddenMenuMealTypes = [],
  mealTypeLabels,
  onOpenPersonalFocus,
  personalFocusEnabled = false,
}: DashboardViewProps) {
  const now = useTickingNow(1000);
  const today = useLocalCalendarDay();
  const [selectedMemberFilter, setSelectedMemberFilter] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const showEditToggle = dashboardEditVisible(dashboardEditAccess, guestActive);

  useEffect(() => {
    if (!showEditToggle && editMode) setEditMode(false);
  }, [showEditToggle, editMode]);

  const toggleMemberFilter = (memberId: string) => {
    setSelectedMemberFilter((prev) => (prev === memberId ? null : memberId));
  };

  const goToPreviousDay = () => onSelectedDateChange(addDays(selectedDate, -1));
  const goToNextDay = () => onSelectedDateChange(addDays(selectedDate, 1));
  const goToToday = () => onSelectedDateChange(startOfDay(new Date()));
  const isViewingToday = isSameDay(selectedDate, today);

  const filteredChores = selectedMemberFilter
    ? chores.filter((c) => c.assigned_to.includes(selectedMemberFilter))
    : chores;

  const { byMember, other } = useFamilyEvents(events, members, selectedDate);
  const mealPlans = useMealPlans();
  const { todaysMenu } = mealPlans;
  const todayKey = localDayKey(today);
  const mealie = useMealieMeals(todayKey, todayKey);
  const addIngredients = useCallback(async (ingredients: string[]) => {
    await addIngredientsToGroceryList(ingredients, groceryListId);
  }, [groceryListId]);
  const { layout: regions, updateLayout, views, activeViewId, setActiveViewId, addView, renameView, removeView } = useDashboardLayout(layout);

  const updateRegion = (region: keyof DashboardRegionLayout, cards: DashboardCard[]) => {
    updateLayout({ ...regions, [region]: cards });
  };

  // Events for the currently selected day, used by the "other" / fallback view
  const todayEvents = useMemo(() => {
    return events
      .filter((e) => isSameDay(startOfDay(parseISO(e.start)), selectedDate))
      .sort((a, b) => a.start.localeCompare(b.start));
  }, [events, selectedDate]);

  // Group the next 7 days of events for the Classic "This Week" column
  // (starts tomorrow — today is covered by the Today column)
  const weekEvents = useMemo(() => {
    const start = addDays(today, 1);
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDays(start, i);
      const dayEvents = events
        .filter((e) => isSameDay(startOfDay(parseISO(e.start)), day))
        .sort((a, b) => a.start.localeCompare(b.start));
      return { day, events: dayEvents };
    });
  }, [events, today]);

  const context: DashboardCardContext = {
    now,
    timeFormat,
    events,
    weather,
    onWeatherClick,
    onEventClick,
    members,
    selectedMemberFilter,
    toggleMemberFilter,
    onOpenPersonalFocus,
    personalFocusEnabled,
    byMember,
    other,
    selectedDate,
    isViewingToday,
    goToPreviousDay,
    goToNextDay,
    goToToday,
    eventsLoading,
    isDayLoaded,
    todayEvents,
    weekEvents,
    todaysMenu,
    mealieMeals: mealie.entries,
    mealieUnavailable: mealie.unavailable,
    mealieSkipDuplicates,
    hiddenMenuMealTypes,
    mealTypeLabels,
    mealPlan: {
      recipes: mealPlans.recipes,
      upsertMeal: mealPlans.upsertMeal,
      deleteMeal: mealPlans.deleteMeal,
      saveRecipe: mealPlans.saveRecipe,
      addIngredients,
    },
    onPlanMeals,
    todoItems,
    onToggleTodo,
    taskmateUsers,
    filteredChores,
    completedChoreIds,
    onToggleChore,
    guestCheckedChoreIds,
    guestActive,
    kidDisplay: false,
    homeSensorsEnabled,
    homeSensors,
    connected,
    grocyEnabled,
  };

  // The legacy composition deliberately bypasses cards, GridStack, persisted
  // widget layouts, and edit mode. This preserves the pre-modular dashboard
  // until Advanced Dashboard is explicitly enabled in Appearance settings.
  if (!advancedDashboard) {
    if (layout === 'classic') {
      return (
        <div className={`dashboard dashboard--classic${hideDashboardSidebar ? ' dashboard--no-sidebar' : ''}`}>
          <ClockWeatherCard config={{}} context={context} />
          <main className="dash-classic">
            <AgendaTodayCard config={{}} context={context} />
            <AgendaWeekCard config={{}} context={context} />
            {!hideDashboardSidebar && (
              <aside className="dash-classic-col dash-classic-sidebar">
                <MenuCard config={{}} context={context} />
                <TasksCard config={{}} context={context} />
                <GrocySidebarCards expiring={grocyExpiringEnabled} missing={grocyMissingEnabled} />
              </aside>
            )}
          </main>
        </div>
      );
    }

    return (
      <div className={`dashboard dashboard--${layout}${hideDashboardSidebar ? ' dashboard--no-sidebar' : ''}`}>
        <ClockWeatherCard config={{}} context={context} />
        <main className="dash-main">
          <FamilyCalendarCard config={{}} context={context} />
        </main>
        {!hideDashboardSidebar && (
          <aside className="dash-sidebar">
            <MenuCard config={{}} context={context} />
            <TasksCard config={{}} context={context} />
            <GrocySidebarCards expiring={grocyExpiringEnabled} missing={grocyMissingEnabled} />
          </aside>
        )}
      </div>
    );
  }

  // ─── Classic: clock + three agenda columns (Today | This Week | Tasks) ───
  if (layout === 'classic') {
    return (
      <div className={`dashboard dashboard--classic dashboard--advanced${hideDashboardSidebar ? ' dashboard--no-sidebar' : ''}`}>
        <EditDashboardToggle
          editMode={editMode}
          onEditMode={setEditMode}
          access={dashboardEditAccess}
          guestActive={guestActive}
          members={members}
        />
        <div className="dash-topbar-region">
          {(views.length > 1 || editMode) && (
            <DashboardViewTabs
              views={views}
              activeViewId={activeViewId}
              editMode={editMode}
              onSelect={setActiveViewId}
              onAdd={addView}
              onRename={renameView}
              onRemove={removeView}
            />
          )}
            <DashboardGridStack
              region="topbar"
              cards={regions.topbar}
              context={context}
              editMode={editMode}
              onChange={(c) => updateRegion('topbar', c)}
            />
        </div>
        <main className="dash-classic">
          {editMode ? (
            <DashboardRegionEditor region="main" cards={regions.main} context={context} onChange={(c) => updateRegion('main', c)} resizable={false} />
          ) : (
            regions.main.map((card) => renderCard(card, context))
          )}
          {!hideDashboardSidebar && (
            <aside className="dash-classic-col dash-classic-sidebar">
              <DashboardGridStack
                region="sidebar"
                cards={regions.sidebar}
                context={context}
                editMode={editMode}
                onChange={(c) => updateRegion('sidebar', c)}
              />
              <GrocySidebarCards expiring={grocyExpiringEnabled} missing={grocyMissingEnabled} />
            </aside>
          )}
        </main>
      </div>
    );
  }

  return (
    <div className={`dashboard dashboard--${layout} dashboard--advanced${hideDashboardSidebar ? ' dashboard--no-sidebar' : ''}`}>
      {/* ─── TOP BAR: Time + Date + Weather ─── */}
      <EditDashboardToggle
        editMode={editMode}
        onEditMode={setEditMode}
        access={dashboardEditAccess}
        guestActive={guestActive}
        members={members}
      />
      <div className="dash-topbar-region">
        {(views.length > 1 || editMode) && (
          <DashboardViewTabs
            views={views}
            activeViewId={activeViewId}
            editMode={editMode}
            onSelect={setActiveViewId}
            onAdd={addView}
            onRename={renameView}
            onRemove={removeView}
          />
        )}
        <DashboardGridStack
          region="topbar"
          cards={regions.topbar}
          context={context}
          editMode={editMode}
          onChange={(c) => updateRegion('topbar', c)}
        />
      </div>

      {/* ─── MAIN: Per-member calendar columns ─── */}
      <main className="dash-main">
        <DashboardGridStack
          region="main"
          cards={regions.main}
          context={context}
          editMode={editMode}
          onChange={(c) => updateRegion('main', c)}
        />
      </main>

      {/* ─── SIDEBAR: Menu + Tasks + Chores ─── */}
      {!hideDashboardSidebar && (
        <aside className="dash-sidebar">
          <DashboardGridStack
            region="sidebar"
            cards={regions.sidebar}
            context={context}
            editMode={editMode}
            onChange={(c) => updateRegion('sidebar', c)}
          />
          <GrocySidebarCards expiring={grocyExpiringEnabled} missing={grocyMissingEnabled} />
        </aside>
      )}
    </div>
  );
}
