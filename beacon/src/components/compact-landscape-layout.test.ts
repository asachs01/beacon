import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), '../styles');
const css = [
  'tokens.css',
  'beacon.css',
  'dashboard.css',
  'focus.css',
  'voice-assist.css',
  'intercom.css',
  'magic-import.css',
].map((name) => readFileSync(join(stylesDir, name), 'utf8')).join('\n');

/**
 * Compact landscape (Portal Mini / 8-inch) fixtures.
 * Asserts the Now CTA stays on-screen, FABs clear Done chips, and
 * 1280×800 wall tablets keep the large Kid Display proportions.
 */

function kidHtml(options: { doneChip?: boolean } = {}): string {
  const done = options.doneChip
    ? `<section class="focus-done-tray" aria-label="Done">
        <h2>Done</h2>
        <ul class="focus-done-list">
          <li><button type="button" class="focus-done-chip" aria-label="Undo Make bed">🛏️</button></li>
        </ul>
      </section>`
    : '';
  return `<!doctype html>
    <html data-theme="dark">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>${css}</style>
      </head>
      <body style="margin:0">
        <div class="focus-view focus-view--younger">
          <div class="focus-sky">
            <header class="focus-header">
              <div class="focus-member">
                <div class="focus-avatar">🧒</div>
                <button type="button" class="focus-mine" aria-label="Make it mine">
                  <span class="focus-mine-glyph">🎨</span>
                </button>
                <div>
                  <div class="focus-greeting">Good morning</div>
                  <div class="focus-name">Sam</div>
                </div>
              </div>
              <div class="focus-sky-mark">
                <div class="kid-lighthouse kid-lighthouse--header" data-lighthouse="svg"></div>
              </div>
              <button type="button" class="focus-clock" aria-label="Clock">
                <div class="focus-time">10:30 AM</div>
                <div class="focus-date">Wednesday, June 17</div>
              </button>
            </header>
          </div>
          <main class="focus-body">
            <div class="focus-primary">
              <div class="focus-board">
                <aside class="focus-weather">
                  <span class="focus-weather-icon" aria-hidden="true">sun</span>
                  <span class="focus-weather-copy"><strong>Shorts day!</strong></span>
                </aside>
                <div class="focus-path" aria-hidden="true">
                  <span class="focus-light focus-light--on"></span>
                  <span class="focus-light focus-light--on"></span>
                  <span class="focus-light"></span>
                </div>
                <div class="focus-now-row">
                  <div class="focus-task-wrap focus-task-wrap--now">
                    <button type="button" class="focus-pill focus-task focus-task--now" aria-label="Complete Get dressed">
                      <span class="focus-pill-icon">👕</span>
                      <span class="focus-pill-label">Get dressed</span>
                      <span class="focus-did-it">I did it!</span>
                    </button>
                  </div>
                  <div class="focus-next-preview">
                    <span class="focus-pill-icon">🎒</span>
                    <span>Pack backpack</span>
                  </div>
                </div>
                ${done}
              </div>
            </div>
          </main>
        </div>
        <div class="voice-assist">
          <div class="voice-assist-controls">
            <button type="button" class="voice-assist-mic" aria-label="Hold to talk"></button>
            <button type="button" class="voice-assist-type" aria-label="Type a command"></button>
          </div>
        </div>
        <button type="button" class="settings-btn settings-btn--primary intercom-launch intercom-launch--kid" aria-label="Call">
          <span class="intercom-launch-icon" aria-hidden="true"></span>
          <span class="intercom-launch-label">Call</span>
        </button>
      </body>
    </html>`;
}

function dashboardHtml(): string {
  const card = (title: string) => `<div class="event-card">
    <span class="event-card-calendar">Calendar</span>
    <span class="event-card-title">${title}</span>
    <span class="event-card-time">9:00 AM - 10:00 AM</span>
  </div>`;
  const member = (name: string, titles: string[]) => `<section class="dash-member-col">
    <button type="button" class="dash-member-header dash-member-header--clickable">
      <span class="dash-member-avatar">${name.slice(0, 1)}</span>
      <span class="dash-member-name">${name}</span>
    </button>
    <div class="dash-member-events">${titles.map(card).join('')}</div>
  </section>`;
  return `<!doctype html>
    <html data-theme="dark">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>${css}</style>
      </head>
      <body style="margin:0;height:100vh">
        <div id="root" style="height:100%">
          <div class="beacon beacon--sidebar-left" style="height:100%">
            <aside class="sidebar sidebar--desktop">
              <button type="button" class="sidebar-icon" aria-label="Dashboard"></button>
              <button type="button" class="sidebar-icon" aria-label="Settings"></button>
            </aside>
            <div class="beacon-main" style="height:100%;min-height:0">
              <div class="dashboard" style="height:100%">
                <div class="dash-topbar">
                  <div class="dash-topbar-left">
                    <div class="dash-topbar-time">10:30 AM</div>
                    <div class="dash-topbar-date">Wednesday, June 17</div>
                    <button type="button" class="dash-day-nav-btn" aria-label="Previous day">‹</button>
                    <button type="button" class="dash-day-nav-btn" aria-label="Next day">›</button>
                  </div>
                </div>
                <main class="dash-main">
                  <div class="dash-family-grid" style="--member-count:4">
                    ${member('Alex', ['Team standup', 'Grocery run'])}
                    ${member('Jordan', ['Library volunteering'])}
                    ${member('Sam', ['Soccer practice'])}
                    ${member('Riley', ['Piano lesson'])}
                  </div>
                </main>
                <aside class="dash-sidebar">
                  <section>
                    <h3 class="dash-sidebar-heading">Tasks</h3>
                    <ul class="task-checklist">
                      <li class="task-checklist-item">
                        <button type="button" class="task-checkbox" aria-label="Complete Make the bed"></button>
                        <span class="task-checklist-name">Make the bed</span>
                      </li>
                    </ul>
                  </section>
                </aside>
              </div>
            </div>
            <button type="button" class="btn--fab" aria-label="Add">+</button>
          </div>
        </div>
      </body>
    </html>`;
}

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

function boxOf(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  });
}

function overlaps(a: Box, b: Box, pad = 2): boolean {
  return !(a.right + pad <= b.left || b.right + pad <= a.left || a.bottom + pad <= b.top || b.bottom + pad <= a.top);
}

/** CSS pixels after layout; Chromium can report 44px as 43.99999. */
function tapPx(value: number): number {
  return Math.round(value);
}

describe('compact landscape 8-inch layout', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
  });

  it.each([
    { width: 800, height: 531 },
    { width: 1024, height: 600 },
  ])('keeps Kid Display Now CTA on-screen at $width x $height', async ({ width, height }) => {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    await page.setContent(kidHtml({ doneChip: true }));

    const didIt = await boxOf(page, '.focus-did-it');
    expect(didIt.bottom, 'I did it clipped').toBeLessThanOrEqual(height + 1);
    expect(didIt.top, 'I did it above fold').toBeGreaterThanOrEqual(0);
    expect(Math.min(didIt.width, didIt.height), 'I did it tap').toBeGreaterThanOrEqual(20);
    expect(didIt.height, 'I did it height').toBeGreaterThanOrEqual(40);

    const lighthouse = await boxOf(page, '.kid-lighthouse--header');
    expect(lighthouse.height, 'lighthouse height').toBeLessThanOrEqual(72);

    const clock = await boxOf(page, '.focus-time');
    expect(clock.height, 'clock height').toBeLessThanOrEqual(36);

    const mic = await boxOf(page, '.voice-assist-mic');
    const type = await boxOf(page, '.voice-assist-type');
    const call = await boxOf(page, '.intercom-launch--kid');
    const done = await boxOf(page, '.focus-done-chip');

    expect(tapPx(mic.width)).toBeGreaterThanOrEqual(44);
    expect(tapPx(mic.height)).toBeGreaterThanOrEqual(44);
    expect(tapPx(type.width)).toBeGreaterThanOrEqual(44);
    expect(tapPx(type.height)).toBeGreaterThanOrEqual(44);
    expect(tapPx(call.height)).toBeGreaterThanOrEqual(44);
    expect(tapPx(done.height)).toBeGreaterThanOrEqual(44);

    expect(overlaps(mic, done), 'mic vs done chip').toBe(false);
    expect(overlaps(type, done), 'type vs done chip').toBe(false);
    expect(overlaps(mic, call), 'mic vs call').toBe(false);
    expect(overlaps(type, call), 'type vs call').toBe(false);

    // Horizontal voice cluster on short landscape.
    expect(Math.abs(mic.top - type.top), 'voice row aligned').toBeLessThanOrEqual(2);

    const next = await boxOf(page, '.focus-next-preview');
    expect(next.right, 'next preview clipped').toBeLessThanOrEqual(width + 1);

    await context.close();
  }, 30_000);

  it.each([
    { width: 800, height: 531 },
    { width: 1024, height: 600 },
  ])('keeps dashboard chrome and touch targets usable at $width x $height', async ({ width, height }) => {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    await page.setContent(dashboardHtml());

    const clock = await boxOf(page, '.dash-topbar-time');
    expect(clock.height, 'dashboard clock').toBeLessThanOrEqual(40);

    const fab = await boxOf(page, '.btn--fab');
    expect(tapPx(fab.width)).toBeGreaterThanOrEqual(44);
    expect(tapPx(fab.height)).toBeGreaterThanOrEqual(44);
    expect(fab.bottom).toBeLessThanOrEqual(height + 1);
    expect(fab.right).toBeLessThanOrEqual(width + 1);

    const nav = await boxOf(page, '.sidebar-icon');
    expect(tapPx(nav.width)).toBeGreaterThanOrEqual(44);
    expect(tapPx(nav.height)).toBeGreaterThanOrEqual(44);

    const checkbox = await boxOf(page, '.task-checkbox');
    expect(tapPx(checkbox.width)).toBeGreaterThanOrEqual(44);
    expect(tapPx(checkbox.height)).toBeGreaterThanOrEqual(44);
    expect(overlaps(fab, checkbox), 'FAB vs task checkbox').toBe(false);

    const dayNav = await boxOf(page, '.dash-day-nav-btn');
    expect(tapPx(dayNav.width)).toBeGreaterThanOrEqual(44);
    expect(tapPx(dayNav.height)).toBeGreaterThanOrEqual(44);

    const title = await page.locator('.event-card-title').first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height };
    });
    expect(title.height).toBeGreaterThan(8);
    expect(title.top).toBeGreaterThanOrEqual(0);
    expect(title.bottom).toBeLessThanOrEqual(height + 1);

    await context.close();
  }, 30_000);

  it('does not shrink the wall-tablet Kid Display Now card at 1280x800', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.setContent(kidHtml());

    const now = await boxOf(page, '.focus-task--now');
    expect(now.height, 'wall Now card').toBeGreaterThanOrEqual(200);

    const icon = await page.locator('.focus-task--now .focus-pill-icon').evaluate((el) =>
      parseFloat(getComputedStyle(el).fontSize),
    );
    expect(icon, 'wall Now icon').toBeGreaterThanOrEqual(120);

    const lighthouse = await boxOf(page, '.kid-lighthouse--header');
    expect(lighthouse.height, 'wall lighthouse').toBeGreaterThanOrEqual(100);

    const mic = await boxOf(page, '.voice-assist-mic');
    const type = await boxOf(page, '.voice-assist-type');
    // Wall tablets keep the vertical mic/type stack.
    expect(type.top).toBeGreaterThan(mic.bottom - 1);

    await context.close();
  }, 30_000);
});
