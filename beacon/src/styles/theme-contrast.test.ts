import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { composite, contrastRatio, pictureExtremes, type Rgba } from '../../bombadil/contrast';
import {
  BACKGROUND_STRENGTH_MAX,
  BACKGROUND_STRENGTH_MIN,
  BACKGROUND_TEXT_MAX_SHARE,
  backgroundScrimOpacity,
} from '../display/background-image';
import { applyStoredTheme } from '../hooks/useTheme';
import { themes } from './themes';

const AA = 4.5;
const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const all = Object.values(themes);

function hex(value: string): Rgba {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (!match) throw new Error(`Expected a #rrggbb color, got "${value}"`);
  const [r, g, b] = match.slice(1).map((part) => parseInt(part, 16));
  return { r, g, b, a: 1 };
}

function css(file: string): string {
  return readFileSync(path.join(__dirname, file), 'utf8');
}

function rule(file: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css(file));
  if (!match) throw new Error(`No "${selector}" rule in ${file}`);
  return match[1];
}

describe('theme text contrast (#426, #427)', () => {
  const tokens = ['textSecondary', 'textMuted', 'successText'] as const;
  const surfaces = ['background', 'surface'] as const;
  const cases = all.flatMap((theme) => tokens.flatMap((token) => (
    surfaces.map((surface) => [theme.id, token, surface, theme.colors[token], theme.colors[surface]] as const)
  )));

  it.each(cases)('%s %s on %s is at least 4.5:1', (_id, _token, _surface, text, background) => {
    expect(contrastRatio(hex(text), hex(background))).toBeGreaterThanOrEqual(AA);
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('style');
    document.documentElement.removeAttribute('data-theme');
  });

  it.each(all.map((theme) => [theme.id, theme] as const))('%s applies its muted and success text', (id, theme) => {
    localStorage.setItem('beacon-theme', id);
    applyStoredTheme();
    const { style } = document.documentElement;
    expect(style.getPropertyValue('--text-muted')).toBe(theme.colors.textMuted);
    expect(style.getPropertyValue('--color-success-text')).toBe(theme.colors.successText);
  });

  it('the Kid Display weather hint stays light on the dark wind-down screen', () => {
    expect(css('focus.css')).toMatch(
      /\.focus-view--winddown:not\(\.focus-view--night\) \.focus-weather span,[^{}]*\{\s*color: var\(--color-paper\)/,
    );
  });

  it('keeps --text-light on the themed muted color', () => {
    expect(css('beacon.css')).toMatch(/--text-light:\s*var\(--text-muted\)/);
  });
});

describe('green text and buttons (#427)', () => {
  it('white on the success fill is at least 4.5:1', () => {
    const fill = /--color-success-fill:\s*(#[0-9a-f]{6})/i.exec(css('tokens.css'));
    expect(fill).not.toBeNull();
    expect(contrastRatio(WHITE, hex(fill![1]))).toBeGreaterThanOrEqual(AA);
  });

  it('Timer Start uses the success fill', () => {
    expect(rule('widgets.css', '.timer-btn--play')).toMatch(/background:\s*var\(--color-success-fill\)/);
  });

  it('the chore reward uses the success text token', () => {
    expect(rule('family.css', '.chore-card-value')).toMatch(/color:\s*var\(--color-success-text\)/);
  });
});

describe('dashboard text over the background image (#378)', () => {
  const strengths = Array.from(
    { length: BACKGROUND_STRENGTH_MAX - BACKGROUND_STRENGTH_MIN + 1 },
    (_, i) => BACKGROUND_STRENGTH_MIN + i,
  );

  it.each(all.map((theme) => [theme.id, theme] as const))(
    '%s primary text is at least 4.5:1 on the scrim at every strength',
    (_id, theme) => {
      const base = hex(theme.colors.background);
      for (const strength of strengths) {
        const scrim = { ...base, a: backgroundScrimOpacity(strength) };
        for (const pixel of pictureExtremes(base, strength / 100)) {
          const ratio = contrastRatio(hex(theme.colors.text), composite(scrim, pixel));
          expect(ratio, `strength ${strength}%`).toBeGreaterThanOrEqual(AA);
        }
      }
    },
  );

  it('uses the strongest scrim when the stored strength is not a number', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const opacity = backgroundScrimOpacity(bad);
      expect(Number.isFinite(opacity)).toBe(true);
      expect(opacity).toBeCloseTo(backgroundScrimOpacity(100), 6);
    }
  });

  it('leaves weak pictures alone and caps the rest', () => {
    expect(backgroundScrimOpacity(BACKGROUND_STRENGTH_MIN)).toBe(0);
    expect(backgroundScrimOpacity(25)).toBe(0);
    for (const strength of strengths.filter((s) => s > 25)) {
      const visible = (strength / 100) * (1 - backgroundScrimOpacity(strength));
      expect(visible).toBeCloseTo(BACKGROUND_TEXT_MAX_SHARE, 6);
    }
  });

  it('un-carded dashboard text uses the scrim and the primary text color', () => {
    const sheet = css('background-image.css');
    const scope = rule('background-image.css', '.beacon--with-background .dashboard');
    for (const token of ['--text-secondary', '--text-muted', '--text-light', '--color-brand-text']) {
      expect(scope).toContain(`${token}: var(--text-primary);`);
    }
    for (const selector of [
      '.dash-topbar-left',
      '.dash-view-tabs',
      '.dash-member-header-row',
      '.dash-sidebar',
      '.dash-classic-sidebar',
      '.dash-member-empty',
      '.dash-week-day-label',
      '.dash-week-empty',
    ]) {
      const escaped = selector.replace('.', '\\.');
      expect(sheet, selector).toMatch(
        new RegExp(`\\.beacon--with-background ${escaped}(?:,[^{}]*)?\\s*\\{[^}]*background: var\\(--dashboard-scrim\\)`),
      );
    }
    expect(sheet).toContain('var(--beacon-background-scrim, 75%)');
  });
});
