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
    if ((style === 'older' || style === 'younger') && displayId) {
      members = DEMO_MEMBERS.map((member) => (
        member.id === displayId ? { ...member, kidDisplayStyle: style } : member
      ));
    }
  }

  const entries: Record<string, unknown> = {
    beacon_family_members: members,
    beacon_chores: DEMO_CHORES,
    beacon_completions: DEMO_COMPLETIONS,
    beacon_streaks: DEMO_STREAKS,
    beacon_routines: DEMO_ROUTINES,
    beacon_routine_completions: DEMO_ROUTINE_COMPLETIONS,
    beacon_meal_plans: DEMO_MEALS,
    'beacon-local-tasks': DEMO_GROCERY,
    'beacon-settings': settings,
  };

  for (const [key, value] of Object.entries(entries)) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  if (settings.themeId) localStorage.setItem('beacon-theme', settings.themeId);
}
