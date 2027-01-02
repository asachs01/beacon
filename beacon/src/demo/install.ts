import {
  DEMO_CHORES,
  DEMO_GROCERY,
  DEMO_MEMBERS,
  DEMO_ROUTINES,
  DEMO_SETTINGS,
} from './fixtures';
import { applyBombadilDemoSeed } from './bombadil-seed';
import {
  demoWeekOffset,
  getDemoCompletions,
  getDemoMeals,
  getDemoRoutineCompletions,
  getDemoStreaks,
  shiftDemoTimestamp,
} from './shift';
import { demoLayoutOverride, demoThemeOverride } from './location';
import type { BeaconSettings } from '../hooks/useSettings';
import type { RoutineTaskCompletion } from '../types/family';

/**
 * Seed localStorage before React renders. The screenshot build calls this
 * from main.tsx; production builds tree-shake the call site.
 */
export function installDemo(): void {
  if (typeof localStorage === 'undefined') return;

  let settings: Partial<BeaconSettings> = { ...DEMO_SETTINGS };
  const theme = demoThemeOverride();
  const layout = demoLayoutOverride();
  if (theme) settings.themeId = theme;
  if (layout) settings.dashboardLayout = layout;

  // Screenshot builds can preview the older Kid Display with
  // ?display=<id>&kidDisplayStyle=older. Production never calls installDemo.
  let members = DEMO_MEMBERS;
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const style = params.get('kidDisplayStyle');
    const displayId = params.get('display');
    const nowNext = params.get('kidNowNext');
    if (displayId && (style === 'older' || style === 'younger' || nowNext === '0' || nowNext === '1')) {
      members = DEMO_MEMBERS.map((member) => (
        member.id === displayId
          ? {
            ...member,
            ...(style === 'older' || style === 'younger' ? { kidDisplayStyle: style } : {}),
            ...(nowNext === '0' || nowNext === '1' ? { kidNowNext: nowNext === '1' } : {}),
          }
          : member
      ));
    }
  }

  // Nightly Bombadil (`?bombadil=1`) overlays PIN + short screensaver on the
  // Rivera fixtures without changing the default screenshot seed.
  ({ settings, members } = applyBombadilDemoSeed(settings, members));

  const now = new Date();
  const offset = demoWeekOffset(now);
  let routineCompletions: RoutineTaskCompletion[] = getDemoRoutineCompletions(now);
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('kidMoment') === 'winddown') {
    // Wind-down screenshot: evening routine fully done the night after DEMO_DAY.
    const extras: RoutineTaskCompletion[] = [
      { routine_id: 'routine-sam-evening', task_id: 'task-sam-pajamas', member_id: 'sam-rivera', completed_at: '2026-06-18T00:00:00.000Z' },
      { routine_id: 'routine-sam-evening', task_id: 'task-sam-story', member_id: 'sam-rivera', completed_at: '2026-06-18T00:05:00.000Z' },
      { routine_id: 'routine-sam-evening', task_id: 'task-sam-lights', member_id: 'sam-rivera', completed_at: '2026-06-18T00:10:00.000Z' },
    ];
    routineCompletions = [
      ...routineCompletions,
      ...extras.map((row) => ({
        ...row,
        completed_at: shiftDemoTimestamp(row.completed_at, offset),
      })),
    ];
  }

  const entries: Record<string, unknown> = {
    beacon_family_members: members,
    beacon_chores: DEMO_CHORES,
    beacon_completions: getDemoCompletions(now),
    beacon_streaks: getDemoStreaks(now),
    beacon_routines: DEMO_ROUTINES,
    beacon_routine_completions: routineCompletions,
    beacon_meal_plans: getDemoMeals(now),
    'beacon-local-tasks': DEMO_GROCERY,
    'beacon-settings': settings,
  };

  for (const [key, value] of Object.entries(entries)) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  if (settings.themeId) localStorage.setItem('beacon-theme', settings.themeId);
}
