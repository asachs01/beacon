import { describe, expect, it } from 'vitest';
import {
  HIDEABLE_TABS,
  firstVisibleView,
  isTabHidden,
  normalizeHiddenTabs,
  splitMobileTabs,
} from './hidden-tabs';

describe('normalizeHiddenTabs', () => {
  it('keeps known ids once, in sidebar order', () => {
    expect(normalizeHiddenTabs(['photos', 'music', 'photos', 'nope', 7, 'settings'])).toEqual(['music', 'photos']);
  });

  it('treats a missing or broken value as nothing hidden', () => {
    expect(normalizeHiddenTabs(undefined)).toEqual([]);
    expect(normalizeHiddenTabs('music')).toEqual([]);
  });

  it('keeps the dashboard when every tab would be hidden', () => {
    const hidden = normalizeHiddenTabs([...HIDEABLE_TABS]);
    expect(hidden).not.toContain('dashboard');
    expect(hidden).toHaveLength(HIDEABLE_TABS.length - 1);
  });
});

describe('isTabHidden', () => {
  it('never hides settings', () => {
    expect(isTabHidden(['settings'], 'settings')).toBe(false);
    expect(isTabHidden(['music'], 'music')).toBe(true);
    expect(isTabHidden(['music'], 'photos')).toBe(false);
  });
});

describe('firstVisibleView', () => {
  it('keeps the preferred view when it is shown', () => {
    expect(firstVisibleView(['music'], 'calendar')).toBe('calendar');
  });

  it('falls back to the dashboard, then the first shown tab', () => {
    expect(firstVisibleView(['music'], 'music')).toBe('dashboard');
    expect(firstVisibleView(['dashboard', 'music'], 'music')).toBe('calendar');
    expect(firstVisibleView(['dashboard', 'calendar', 'chores'], 'dashboard')).toBe('grocery');
  });
});

describe('splitMobileTabs', () => {
  it('matches the original bar when nothing is hidden', () => {
    const { bar, more } = splitMobileTabs([...HIDEABLE_TABS]);
    expect(bar).toEqual(['dashboard', 'calendar', 'chores', 'music']);
    expect(more).toEqual(['grocery', 'meals', 'tasks', 'leaderboard', 'photos', 'timer', 'weather']);
  });

  it('gives a hidden tab\'s slot to the next shown tab', () => {
    const visible = HIDEABLE_TABS.filter((id) => id !== 'music' && id !== 'photos');
    const { bar, more } = splitMobileTabs(visible);
    expect(bar).toEqual(['dashboard', 'calendar', 'chores', 'grocery']);
    expect(more).toEqual(['meals', 'tasks', 'leaderboard', 'timer', 'weather']);
  });

  it('leaves More empty when four or fewer tabs are shown', () => {
    expect(splitMobileTabs(['calendar', 'grocery'])).toEqual({ bar: ['calendar', 'grocery'], more: [] });
  });
});
