import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

/**
 * Regression guards for Android tablet UI polish:
 * shell height (no 100vh bottom strip), header/name spacing via margins,
 * settings/meal/sidebar icon gutters, calendar sidebar sentence case.
 */

const SRC = path.resolve(__dirname, '..');
const BEACON_CSS = readFileSync(path.join(SRC, 'styles', 'beacon.css'), 'utf8');
const SETTINGS_CSS = readFileSync(path.join(SRC, 'styles', 'settings.css'), 'utf8');
const DASHBOARD_CSS = readFileSync(path.join(SRC, 'styles', 'dashboard.css'), 'utf8');
const MEALS_CSS = readFileSync(path.join(SRC, 'styles', 'meals.css'), 'utf8');

function block(css: string, selector: string): string {
  const match = css.match(
    new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]+\\}`, 'm'),
  );
  expect(match, selector).toBeTruthy();
  return match![0];
}

describe('Android UI polish', () => {
  it('fills the WebView with % height instead of 100vh on the shell', () => {
    expect(block(BEACON_CSS, '.beacon')).toMatch(/height:\s*100%/);
    expect(block(BEACON_CSS, '.beacon')).not.toMatch(/height:\s*100vh/);
    // Main sidebar rule (grid-row span) — avoid matching later .sidebar { grid-column } overrides.
    expect(BEACON_CSS).toMatch(/\.sidebar\s*\{[^}]*grid-row:\s*1\s*\/\s*-1[^}]*height:\s*100%/s);
    expect(BEACON_CSS).not.toMatch(/\.sidebar\s*\{[^}]*height:\s*100vh/s);
  });

  it('spaces the family name and date with separator margins (not flex gap alone)', () => {
    expect(block(BEACON_CSS, '.header-left')).toMatch(/gap:\s*0/);
    expect(block(BEACON_CSS, '.header-separator')).toMatch(/margin:\s*0\s+16px/);
  });

  it('keeps the offline connection badge spaced from the date when header gap is 0', () => {
    expect(block(BEACON_CSS, '.connection-status')).toMatch(/margin-left:\s*16px/);
  });

  it('keeps settings nav icons clear of their labels via svg margin', () => {
    expect(block(SETTINGS_CSS, '.settings-nav-item')).toMatch(/gap:\s*0/);
    expect(block(SETTINGS_CSS, '.settings-nav-item svg')).toMatch(/margin-right:\s*12px/);
  });

  it('keeps meal list icons clear of their labels via icon margin', () => {
    expect(block(MEALS_CSS, '.dash-menu-button')).toMatch(/gap:\s*0/);
    expect(block(DASHBOARD_CSS, '.dash-menu-icon')).toMatch(/margin-right:\s*12px/);
  });

  it('keeps sidebar nav labels clear of their icons via label margin', () => {
    expect(block(BEACON_CSS, '.sidebar-icon')).toMatch(/gap:\s*0/);
    expect(block(BEACON_CSS, '.sidebar-icon-label')).toMatch(/margin-top:\s*4px/);
  });

  it('drops uppercase / small-caps styling on calendar Today and Tasks headings', () => {
    const heading = block(BEACON_CSS, '.cal-sidebar-heading');
    expect(heading).not.toMatch(/text-transform:\s*uppercase/);
    expect(heading).not.toMatch(/font-variant:\s*small-caps/);
  });

  it('keeps multi-day all-day bars aligned with the All day gutter label', () => {
    // Structural contract: multiday wrapper hosts the gutter label (see WeekCalendar).
    expect(BEACON_CSS).toMatch(/\.week-allday-multiday-wrapper\s+\.week-allday-label/);
    expect(block(BEACON_CSS, '.week-allday-multiday-wrapper')).toMatch(/align-items:\s*start/);
    const gutter = block(BEACON_CSS, '.week-allday-multiday-wrapper .week-allday-label');
    expect(gutter).toMatch(/align-self:\s*start/);
    expect(gutter).toMatch(/height:\s*24px/);
  });
});
