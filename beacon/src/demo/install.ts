import {
  DEMO_CHORES,
  DEMO_COMPLETIONS,
  DEMO_GROCERY,
  DEMO_MEALS,
  DEMO_MEMBERS,
  DEMO_ROUTINE_COMPLETIONS,
  DEMO_ROUTINES,
  DEMO_SETTINGS,
  DEMO_STREAKS,
} from './fixtures';
import { demoLayoutOverride, demoThemeOverride } from './location';
import type { BeaconSettings } from '../hooks/useSettings';

/**
 * Seed localStorage before React renders. The screenshot build calls this
 * from main.tsx; production builds tree-shake the call site.
 */
export function installDemo(): void {
  if (typeof localStorage === 'undefined') return;

  const settings: Partial<BeaconSettings> = { ...DEMO_SETTINGS };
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

  let routineCompletions = DEMO_ROUTINE_COMPLETIONS;
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('kidMoment') === 'winddown') {
    routineCompletions = [
      ...DEMO_ROUTINE_COMPLETIONS,
      { routine_id: 'routine-sam-evening', task_id: 'task-sam-pajamas', member_id: 'sam-rivera', completed_at: '2026-06-18T00:00:00.000Z' },
      { routine_id: 'routine-sam-evening', task_id: 'task-sam-story', member_id: 'sam-rivera', completed_at: '2026-06-18T00:05:00.000Z' },
      { routine_id: 'routine-sam-evening', task_id: 'task-sam-lights', member_id: 'sam-rivera', completed_at: '2026-06-18T00:10:00.000Z' },
    ];
  }

  const entries: Record<string, unknown> = {
    beacon_family_members: members,
    beacon_chores: DEMO_CHORES,
    beacon_completions: DEMO_COMPLETIONS,
    beacon_streaks: DEMO_STREAKS,
    beacon_routines: DEMO_ROUTINES,
    beacon_routine_completions: routineCompletions,
    beacon_meal_plans: DEMO_MEALS,
    'beacon-local-tasks': DEMO_GROCERY,
    'beacon-settings': settings,
  };

  for (const [key, value] of Object.entries(entries)) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  if (settings.themeId) localStorage.setItem('beacon-theme', settings.themeId);
}
