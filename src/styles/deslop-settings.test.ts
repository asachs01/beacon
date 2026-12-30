import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

/**
 * Regression guards for the settings deslop pass.
 * Middot/pipe label joiners, nav left-border accents, status-dot glows,
 * and all-caps group titles must stay gone.
 */

const SRC = path.resolve(__dirname, '..');
const COMPONENTS = path.join(SRC, 'components');
const STYLES = path.join(SRC, 'styles');

const GUARDED_TSX = [
  path.join(COMPONENTS, 'SettingsView.tsx'),
  path.join(COMPONENTS, 'MealieIntegrationStatus.tsx'),
  path.join(COMPONENTS, 'IntercomSettings.tsx'),
  path.join(COMPONENTS, 'PairedDevicesSettings.tsx'),
  path.join(COMPONENTS, 'PhotoSourceSettings.tsx'),
];

/** Strip comments, then collect string literals and JSX text nodes (rendered copy). */
function renderedCopyChunks(source: string): string[] {
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const strings = [...withoutComments.matchAll(/(['"`])((?:\\.|(?!\1)[\s\S])*)\1/g)].map((m) => m[2]);
  const jsxText = [...withoutComments.matchAll(/>([^<{]+)</g)]
    .map((m) => m[1].trim())
    .filter(Boolean);
  return [...strings, ...jsxText];
}

describe('deslop settings', () => {
  it('does not join rendered settings labels with middot separators', () => {
    for (const file of GUARDED_TSX) {
      for (const chunk of renderedCopyChunks(readFileSync(file, 'utf8'))) {
        expect(chunk, `${path.relative(SRC, file)}: ${chunk.slice(0, 80)}`).not.toContain('·');
        expect(chunk, `${path.relative(SRC, file)}: ${chunk.slice(0, 80)}`).not.toMatch(/&middot;/i);
      }
    }
  });

  it('stacks Mealie / HA status and device meta without inline joiners', () => {
    const mealie = readFileSync(path.join(COMPONENTS, 'MealieIntegrationStatus.tsx'), 'utf8');
    expect(mealie).toMatch(/settings-status-lines/);
    const settings = readFileSync(path.join(COMPONENTS, 'SettingsView.tsx'), 'utf8');
    expect(settings).toMatch(/settings-status-lines/);
    expect(settings).toMatch(/settings-fm-role--meta/);
    const paired = readFileSync(path.join(COMPONENTS, 'PairedDevicesSettings.tsx'), 'utf8');
    expect(paired).toMatch(/settings-row-label--stacked/);
    const intercom = readFileSync(path.join(COMPONENTS, 'IntercomSettings.tsx'), 'utf8');
    expect(intercom).toMatch(/settings-row-label--stacked/);
  });

  it('keeps settings nav font-weight constant on selection', () => {
    const css = readFileSync(path.join(STYLES, 'settings.css'), 'utf8');
    const base = css.match(/\.settings-nav-item\s*\{[^}]+\}/);
    const active = css.match(/\.settings-nav-item--active\s*\{[^}]+\}/g) ?? [];
    expect(base).toBeTruthy();
    const baseWeight = base![0].match(/font-weight:\s*(\d+)/)?.[1];
    expect(baseWeight).toBeTruthy();
    for (const block of active) {
      const weight = block.match(/font-weight:\s*(\d+)/)?.[1];
      if (weight) expect(weight, block).toBe(baseWeight);
    }
    // Mobile active underline reserves space (transparent border always present).
    expect(css).toMatch(/\.settings-nav-item\s*\{[^}]*border-bottom:\s*3px\s+solid\s+transparent/s);
    expect(css).toMatch(/\.settings-nav-item--active\s*\{[^}]*border-bottom-color:\s*var\(--accent\)/s);
  });

  it('drops nav left-border accents, status-dot glows, and uppercase group titles', () => {
    const css = readFileSync(path.join(STYLES, 'settings.css'), 'utf8');
    expect(css).not.toMatch(/\.settings-nav-item[^{]*\{[^}]*border-left:\s*3px/);
    expect(css).not.toMatch(/\.settings-nav-item--active[^{]*\{[^}]*border-left-color:\s*var\(--accent\)/);
    expect(css).not.toMatch(/\.settings-status-dot--(?:connected|disconnected)[^{]*\{[^}]*box-shadow:\s*0 0 6px/);
    const group = css.match(/\.settings-group-title\s*\{[^}]+\}/);
    expect(group).toBeTruthy();
    expect(group![0]).not.toMatch(/text-transform:\s*uppercase/);
  });

  it('stacks album title and status lines on their own full-width row', () => {
    const photo = readFileSync(path.join(COMPONENTS, 'PhotoSourceSettings.tsx'), 'utf8');
    expect(photo).toMatch(/photo-album-title/);
    expect(photo).toMatch(/settings-status-lines/);
    const css = readFileSync(path.join(STYLES, 'settings.css'), 'utf8');
    const note = css.match(/\.photo-album-note\s*\{[^}]+\}/);
    expect(note).toBeTruthy();
    expect(note![0]).toMatch(/flex-direction:\s*column/);
    expect(note![0]).toMatch(/flex:\s*1\s+1\s+100%/);
    expect(note![0]).toMatch(/min-width:\s*0/);
  });

  it('keeps the voice button sublabel’s plain-HTTP fallback on the wall', () => {
    const en = readFileSync(path.join(SRC, 'i18n', 'translations', 'en.ts'), 'utf8');
    const match = en.match(/'settings\.display\.voiceButtonSublabel':\s*'((?:\\'|[^'])*)'/);
    expect(match).toBeTruthy();
    expect(match![1].toLowerCase()).toMatch(/http/);
    expect(match![1].toLowerCase()).toMatch(/text box|textbox/);
  });

  it('does not leave dead weather-art or unused glow keyframes in settings.css', () => {
    const css = readFileSync(path.join(STYLES, 'settings.css'), 'utf8');
    expect(css).not.toMatch(/focus-weather-art|@keyframes\s+settings-glow/);
  });
});
