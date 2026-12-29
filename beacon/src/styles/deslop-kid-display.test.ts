import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

/**
 * Regression guards for the Kid Display deslop pass.
 * User-chosen avatar/task emoji in kid-model stay; UI chrome must not use
 * sparkles, star emoji rewards, weather emoji art, or middot label joiners.
 */

const SRC = path.resolve(__dirname, '..');
const FOCUS = path.join(SRC, 'components', 'focus');
const STYLES = path.join(SRC, 'styles');

const GUARDED = [
  path.join(FOCUS, 'FocusTask.tsx'),
  path.join(FOCUS, 'FocusView.tsx'),
  path.join(FOCUS, 'FocusBoard.tsx'),
  path.join(STYLES, 'focus.css'),
];

const EMOJI_UI = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u;

describe('deslop kid display', () => {
  it('does not use sparkle markup or star emoji rewards in FocusTask', () => {
    const task = readFileSync(path.join(FOCUS, 'FocusTask.tsx'), 'utf8');
    expect(task).not.toMatch(/focus-sparkles|IconSparkles|Sparkles/);
    expect(task).not.toContain('⭐');
    expect(task).toMatch(/from 'lucide-react'/);
    expect(task).toMatch(/\bStar\b/);
  });

  it('uses Lucide weather icons without emoji weather art', () => {
    const view = readFileSync(path.join(FOCUS, 'FocusView.tsx'), 'utf8');
    expect(view).not.toMatch(/WEATHER_EMOJI/);
    expect(view).not.toMatch(/focus-weather-art/);
    expect(view).toMatch(/CloudRain|Shirt|ThermometerSun|\bSun\b/);
    expect(view).toMatch(/hint === 'shorts'[\s\S]*ThermometerSun/);
    expect(view).not.toMatch(EMOJI_UI);
  });

  it('does not join Later labels with a middot', () => {
    const board = readFileSync(path.join(FOCUS, 'FocusBoard.tsx'), 'utf8');
    expect(board).not.toContain('·');
    expect(board).toMatch(/focus-later-label/);
    expect(board).toMatch(/focus-later-count/);
  });

  it('drops colored left-border accents and sparkle CSS on Kid Display chrome', () => {
    const css = readFileSync(path.join(STYLES, 'focus.css'), 'utf8');
    expect(css).not.toMatch(/border-left:\s*4px\s+solid\s+var\(--focus-accent\)/);
    expect(css).not.toMatch(/\.focus-sparkles/);
    expect(css).not.toMatch(/0 0 28px var\(--color-brand\)/);
    expect(css).not.toMatch(/focus-weather-art/);
    // Inline-flex for Later label+count only — not the Hide/Show completed control.
    const laterFlex = [...css.matchAll(/([^{};\n]*\.focus-later)\s*\{([^}]*)\}/g)];
    const flexRules = laterFlex.filter(([, , body]) => /display:\s*inline-flex/.test(body));
    expect(flexRules.length).toBeGreaterThan(0);
    for (const [, selector] of flexRules) {
      expect(selector).toMatch(/\.focus-later-block/);
    }
    // Wind-down lighthouse pulse is intentional product character — keep the keyframes wired.
    expect(css).toMatch(/\.focus-view--winddown\s+\.focus-glow-1\s*\{[^}]*animation:\s*focus-glow/);
    expect(css).toMatch(/@keyframes\s+focus-glow/);
  });

  it('avoids all-caps eyebrow labels on calendar week chrome', () => {
    const css = readFileSync(path.join(STYLES, 'focus.css'), 'utf8');
    // Combined selectors (.focus-agenda-yours, .focus-week-yours { ... }) need a looser match.
    for (const selector of ['.focus-calendar-sub', '.focus-agenda-yours', '.focus-week-dow']) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const block = css.match(new RegExp(`${escaped}[^{]*\\{[^}]+\\}`, 'm'));
      expect(block, selector).toBeTruthy();
      expect(block![0], selector).not.toMatch(/text-transform:\s*uppercase/);
    }
  });

  it('keeps guarded kid UI files free of middot separators', () => {
    for (const file of GUARDED) {
      const text = readFileSync(file, 'utf8');
      expect(text, path.relative(SRC, file)).not.toContain('·');
    }
  });
});
