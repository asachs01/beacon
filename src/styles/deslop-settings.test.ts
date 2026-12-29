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

const GUARDED = [
  path.join(COMPONENTS, 'SettingsView.tsx'),
  path.join(COMPONENTS, 'MealieIntegrationStatus.tsx'),
  path.join(COMPONENTS, 'IntercomSettings.tsx'),
  path.join(COMPONENTS, 'PairedDevicesSettings.tsx'),
  path.join(COMPONENTS, 'PhotoSourceSettings.tsx'),
  path.join(STYLES, 'settings.css'),
];

describe('deslop settings', () => {
  it('does not join settings labels with middot separators', () => {
    for (const file of GUARDED) {
      const text = readFileSync(file, 'utf8');
      expect(text, path.relative(SRC, file)).not.toContain('·');
      expect(text, path.relative(SRC, file)).not.toMatch(/&middot;/i);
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

  it('drops nav left-border accents, status-dot glows, and uppercase group titles', () => {
    const css = readFileSync(path.join(STYLES, 'settings.css'), 'utf8');
    expect(css).not.toMatch(/\.settings-nav-item[^{]*\{[^}]*border-left:\s*3px/);
    expect(css).not.toMatch(/\.settings-nav-item--active[^{]*\{[^}]*border-left-color:\s*var\(--accent\)/);
    expect(css).not.toMatch(/\.settings-status-dot--(?:connected|disconnected)[^{]*\{[^}]*box-shadow:\s*0 0 6px/);
    const group = css.match(/\.settings-group-title\s*\{[^}]+\}/);
    expect(group).toBeTruthy();
    expect(group![0]).not.toMatch(/text-transform:\s*uppercase/);
  });

  it('does not leave dead weather-art or unused glow keyframes in settings.css', () => {
    const css = readFileSync(path.join(STYLES, 'settings.css'), 'utf8');
    expect(css).not.toMatch(/focus-weather-art|@keyframes\s+settings-glow/);
  });
});
