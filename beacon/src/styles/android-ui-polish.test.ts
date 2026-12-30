import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

/**
 * Regression guards for Android tablet UI polish:
 * EdgeToEdge + SystemBars (native inset once), header/name spacing via margins,
 * settings/meal/sidebar/filter/task icon gutters (flex gap fails on WebView < 84),
 * calendar sidebar FAB clearance, sentence case.
 *
 * Keep inset handling Android-only: do not add viewport-fit=cover. Capacitor 8
 * SystemBars switches to CSS passthrough when WebView >= 140 AND
 * viewport-fit=cover is set; Beacon has no top safe-area pad, so modern phones
 * would draw the header under the status bar.
 */

const SRC = path.resolve(__dirname, '..');
const ROOT = path.resolve(SRC, '..');
const BEACON_CSS = readFileSync(path.join(SRC, 'styles', 'beacon.css'), 'utf8');
const SETTINGS_CSS = readFileSync(path.join(SRC, 'styles', 'settings.css'), 'utf8');
const DASHBOARD_CSS = readFileSync(path.join(SRC, 'styles', 'dashboard.css'), 'utf8');
const MEALS_CSS = readFileSync(path.join(SRC, 'styles', 'meals.css'), 'utf8');
const INDEX_HTML = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const MAIN_ACTIVITY = readFileSync(
  path.join(ROOT, 'android/app/src/main/java/com/sachshaus/beacon/MainActivity.java'),
  'utf8',
);
const MANIFEST = readFileSync(path.join(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
const CAP_CONFIG = readFileSync(path.join(ROOT, 'capacitor.config.ts'), 'utf8');

function block(css: string, selector: string): string {
  const match = css.match(
    new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]+\\}`, 'm'),
  );
  expect(match, selector).toBeTruthy();
  return match![0];
}

describe('Android UI polish', () => {
  it('enables edge-to-edge before BridgeActivity.onCreate so SystemBars does not double-pad', () => {
    expect(MAIN_ACTIVITY).toContain('import androidx.activity.EdgeToEdge;');
    const onCreate = MAIN_ACTIVITY.slice(MAIN_ACTIVITY.indexOf('void onCreate'));
    const edgeAt = onCreate.indexOf('EdgeToEdge.enable(this);');
    const superAt = onCreate.indexOf('super.onCreate(savedInstanceState);');
    expect(edgeAt).toBeGreaterThan(-1);
    expect(superAt).toBeGreaterThan(edgeAt);
  });

  it('keeps SystemBars on the native padding path (no viewport-fit=cover)', () => {
    // Without viewport-fit=cover, Capacitor SystemBars pads the WebView parent
    // on every WebView version — including >= 140 — so the header stays below
    // the status bar without CSS safe-area handling.
    expect(INDEX_HTML).not.toMatch(/viewport-fit\s*=\s*cover/);
    expect(CAP_CONFIG).not.toMatch(/overlaysWebView:\s*true/);
    expect(CAP_CONFIG).not.toMatch(/SystemBars\s*:/);
  });

  it('keeps adjustResize so the IME shrinks the activity with SystemBars IME pad', () => {
    expect(MANIFEST).toMatch(/android:windowSoftInputMode="adjustResize"/);
  });

  it('keeps 100vh on the shell (native EdgeToEdge + SystemBars pad owns the bottom inset)', () => {
    expect(block(BEACON_CSS, '.beacon')).toMatch(/height:\s*100vh/);
    // Main sidebar rule (grid-row span) — avoid matching later .sidebar { grid-column } overrides.
    expect(BEACON_CSS).toMatch(/\.sidebar\s*\{[^}]*grid-row:\s*1\s*\/\s*-1[^}]*height:\s*100vh/s);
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
    expect(block(BEACON_CSS, '.sidebar-icon-label')).toMatch(/margin-top:\s*2px/);
  });

  it('keeps the sidebar wide enough for the Leaderboard label', () => {
    expect(BEACON_CSS).toMatch(/--sidebar-width:\s*88px/);
  });

  it('spaces calendar filter dots from member names via margin (not flex gap)', () => {
    expect(block(BEACON_CSS, '.filter-pill')).toMatch(/gap:\s*0/);
    expect(block(BEACON_CSS, '.filter-dot')).toMatch(/margin-right:\s*6px/);
  });

  it('spaces Today list event dots from titles via margin (not flex gap)', () => {
    expect(block(BEACON_CSS, '.cal-sidebar-event')).toMatch(/gap:\s*0/);
    expect(block(BEACON_CSS, '.cal-sidebar-event-dot')).toMatch(/margin-right:\s*10px/);
  });

  it('spaces task icons from titles via margin (not flex gap)', () => {
    expect(block(DASHBOARD_CSS, '.task-checklist-label')).toMatch(/gap:\s*0/);
    expect(block(DASHBOARD_CSS, '.task-checklist-icon')).toMatch(/margin-right:\s*8px/);
  });

  it('spaces Family Members role and PIN badge without flex gap', () => {
    expect(block(SETTINGS_CSS, '.settings-fm-role--meta')).toMatch(/gap:\s*0/);
    expect(block(SETTINGS_CSS, '.settings-fm-pin-badge')).toMatch(/margin-left:\s*10px/);
    expect(block(SETTINGS_CSS, '.settings-fm-avatar')).toMatch(/margin-right:\s*12px/);
  });

  it('shortens the calendar sidebar so the Omni-Add FAB does not cover the last assignee', () => {
    const sidebar = block(BEACON_CSS, '.calendar-sidebar');
    expect(sidebar).toMatch(/margin-bottom:\s*calc\(72px\s*\+\s*24px\s*\+\s*8px\)/);
    expect(sidebar).toMatch(/max-height:\s*100%/);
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
