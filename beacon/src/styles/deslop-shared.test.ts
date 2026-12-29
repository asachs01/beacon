import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

/**
 * Regression guards for the shared / empty-states deslop pass.
 * No emoji weather art, Music empty emoji, middot weather/timer chips,
 * or leftover weatherIcon string helper.
 */

const SRC = path.resolve(__dirname, '..');
const COMPONENTS = path.join(SRC, 'components');
const TYPES = path.join(SRC, 'types');
const STYLES = path.join(SRC, 'styles');

const GUARDED = [
  path.join(TYPES, 'weather-icons.ts'),
  path.join(COMPONENTS, 'WeatherGlyph.tsx'),
  path.join(COMPONENTS, 'WeatherView.tsx'),
  path.join(COMPONENTS, 'focus', 'FocusView.tsx'),
  path.join(COMPONENTS, 'MusicView.tsx'),
  path.join(COMPONENTS, 'ActiveTimerChip.tsx'),
  path.join(COMPONENTS, 'PhotoFrame.tsx'),
  path.join(STYLES, 'weather.css'),
  path.join(STYLES, 'music.css'),
  path.join(STYLES, 'widgets.css'),
  path.join(STYLES, 'focus.css'),
];

const EMOJI_UI = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u;

describe('deslop shared / empty states', () => {
  it('uses Lucide weather glyphs without emoji weatherIcon helper', () => {
    const icons = readFileSync(path.join(TYPES, 'weather-icons.ts'), 'utf8');
    expect(icons).not.toMatch(/WEATHER_ICONS|weatherIcon\s*\(/);
    expect(icons).not.toContain('·');
    expect(icons).not.toMatch(EMOJI_UI);

    const glyph = readFileSync(path.join(COMPONENTS, 'WeatherGlyph.tsx'), 'utf8');
    expect(glyph).toMatch(/from 'lucide-react'/);
    expect(glyph).toMatch(/CloudRain|Sun|Moon/);

    const view = readFileSync(path.join(COMPONENTS, 'WeatherView.tsx'), 'utf8');
    expect(view).toMatch(/WeatherGlyph/);
    expect(view).not.toMatch(/weatherIcon/);
  });

  it('keeps Kid Display weather Lucide-only (reconciles with deslop-kid-display)', () => {
    const focus = readFileSync(path.join(COMPONENTS, 'focus', 'FocusView.tsx'), 'utf8');
    expect(focus).not.toMatch(/WEATHER_EMOJI/);
    expect(focus).not.toMatch(/focus-weather-art/);
    expect(focus).toMatch(/ThermometerSun/);
    expect(focus).not.toMatch(EMOJI_UI);
    const css = readFileSync(path.join(STYLES, 'focus.css'), 'utf8');
    expect(css).not.toMatch(/focus-weather-art/);
  });

  it('uses a Lucide Music icon for the empty players state', () => {
    const music = readFileSync(path.join(COMPONENTS, 'MusicView.tsx'), 'utf8');
    expect(music).not.toContain('🎵');
    expect(music).toMatch(/\bMusic\b/);
    expect(music).toMatch(/music-empty-icon/);
  });

  it('stacks timer chip name and time without middot joiners', () => {
    const chip = readFileSync(path.join(COMPONENTS, 'ActiveTimerChip.tsx'), 'utf8');
    expect(chip).not.toContain('·');
    expect(chip).toMatch(/timer-chip-name/);
    expect(chip).toMatch(/timer-chip-time/);
    expect(chip).toMatch(/chipOpenManyRunning/);
    expect(chip).not.toMatch(/chipRunningOne|chipRunningMany'/);
  });

  it('softens uppercase eyebrows on shared weather/music/timer chrome', () => {
    for (const [file, selector] of [
      [path.join(STYLES, 'weather.css'), '.weather-detail-label'],
      [path.join(STYLES, 'music.css'), '.music-player-dropdown-playing'],
      [path.join(STYLES, 'widgets.css'), '.timer-custom-label'],
      [path.join(STYLES, 'widgets.css'), '.countdown-days-label'],
    ] as const) {
      const css = readFileSync(file, 'utf8');
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const block = css.match(new RegExp(`${escaped}\\s*\\{[^}]+\\}`, 'm'));
      expect(block, selector).toBeTruthy();
      expect(block![0], selector).not.toMatch(/text-transform:\s*uppercase/);
    }
  });

  it('keeps guarded shared files free of middot separators', () => {
    for (const file of GUARDED) {
      const text = readFileSync(file, 'utf8');
      expect(text, path.relative(SRC, file)).not.toContain('·');
    }
  });
});
