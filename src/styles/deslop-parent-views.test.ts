import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

/**
 * Regression guards for the parent-views deslop pass.
 * Sibling pages (calendar / chores / meals / lists / dashboard cards) must not
 * reintroduce middot/pipe label joiners, emoji-as-UI-icons, or sparkle imports.
 */

const SRC = path.resolve(__dirname, '..');
const COMPONENTS = path.join(SRC, 'components');
const DISPLAY = path.join(SRC, 'display');

const PARENT_FILES = [
  path.join(DISPLAY, 'chore-frequency.ts'),
  path.join(COMPONENTS, 'ChoreCard.tsx'),
  path.join(COMPONENTS, 'ChoresView.tsx'),
  path.join(COMPONENTS, 'Leaderboard.tsx'),
  path.join(COMPONENTS, 'StreakBadge.tsx'),
  path.join(COMPONENTS, 'EventDetailsPopover.tsx'),
  path.join(COMPONENTS, 'meals', 'MealSlotEditor.tsx'),
  path.join(COMPONENTS, 'cards', 'MenuCard.tsx'),
  path.join(COMPONENTS, 'cards', 'FamilyCalendarCard.tsx'),
  path.join(COMPONENTS, 'cards', 'registry.tsx'),
  path.join(COMPONENTS, 'cards', 'CardPickerModal.tsx'),
];

const EMOJI_UI = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u;

describe('deslop parent views', () => {
  it('does not join labels with middot separators in parent-view source', () => {
    for (const file of PARENT_FILES) {
      const text = readFileSync(file, 'utf8');
      expect(text, path.relative(SRC, file)).not.toContain('·');
    }
  });

  it('does not use emoji as UI icons in card picker, menu, other-calendar, or streak badge', () => {
    const guarded = [
      path.join(COMPONENTS, 'cards', 'registry.tsx'),
      path.join(COMPONENTS, 'cards', 'MenuCard.tsx'),
      path.join(COMPONENTS, 'cards', 'FamilyCalendarCard.tsx'),
      path.join(COMPONENTS, 'StreakBadge.tsx'),
      path.join(COMPONENTS, 'Leaderboard.tsx'),
    ];
    for (const file of guarded) {
      const text = readFileSync(file, 'utf8');
      expect(text, path.relative(SRC, file)).not.toMatch(EMOJI_UI);
    }
  });

  it('does not import sparkle icons in parent views', () => {
    for (const file of PARENT_FILES) {
      const text = readFileSync(file, 'utf8');
      expect(text, path.relative(SRC, file)).not.toMatch(/Sparkle|sparkle|IconSparkles/);
    }
  });

  it('drops all-caps eyebrow styling on dashboard/meals/grocery/calendar section labels', () => {
    const styles = [
      path.join(SRC, 'styles', 'dashboard.css'),
      path.join(SRC, 'styles', 'meals.css'),
      path.join(SRC, 'styles', 'grocery.css'),
      path.join(SRC, 'styles', 'beacon.css'),
    ];
    const selectors = [
      '.dash-sidebar-heading',
      '.dash-menu-type',
      '.dash-week-day-label',
      '.dashboard-section-title',
      '.dash-member-name',
      '.event-card-calendar',
      '.grocery-view-section-header',
      '.meals-grid th',
      '.meals-mealie-badge',
      '.cal-sidebar-heading',
    ];
    for (const file of styles) {
      const css = readFileSync(file, 'utf8');
      for (const selector of selectors) {
        if (!css.includes(selector)) continue;
        const blockMatch = css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]+\\}`, 'm'));
        if (!blockMatch) continue;
        expect(blockMatch[0], `${path.basename(file)} ${selector}`).not.toMatch(/text-transform:\s*uppercase/);
      }
    }
  });

  it('keeps Portal Mini (800x531) layout tokens free of fixed heights that force main panels off-screen', () => {
    // Soft guard: dashboard family grid must allow shrink (min-height: 0) so 800x531 does not clip.
    const dashboard = readFileSync(path.join(SRC, 'styles', 'dashboard.css'), 'utf8');
    expect(dashboard).toMatch(/\.dash-member-events[\s\S]*?min-height:\s*0/);
    expect(dashboard).toMatch(/\.dash-family-grid|grid-template/);
  });
});
