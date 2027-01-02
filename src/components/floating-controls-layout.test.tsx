import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render } from '@testing-library/react';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { findFloatingOverlaps } from '../../bombadil/floating-overlap';
import { FocusMakeItMine } from './focus/FocusMakeItMine';

/**
 * The voice buttons and quick add are fixed over the corners of every view.
 * They covered "Add chore" and the Make it mine sheet (#367), the Photo Frame
 * clock (#377), and the last task's assignee badge (#425). These fixtures run
 * the same geometry check as the Bombadil `floatingControlsStayClear` property
 * against the real stylesheets, in the order main.tsx loads them.
 *
 * If one fails, reserve the corner with --voice-gutter-* or --fab-gutter-bottom
 * (beacon.css) instead of moving the buttons for a single view.
 */
const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = [
  // BackgroundImage.tsx imports this one, so it loads before the main.tsx list.
  'styles/background-image.css',
  ...[...readFileSync(join(srcDir, 'main.tsx'), 'utf8').matchAll(/import '\.\/(styles\/[\w-]+\.css)'/g)].map((match) => match[1]),
].map((file) => readFileSync(join(srcDir, file), 'utf8')).join('\n');

const voice = `<div class="voice-assist"><div class="voice-assist-controls">
  <button type="button" class="voice-assist-mic" aria-label="Hold to talk"></button>
  <button type="button" class="voice-assist-type" aria-label="Type a command"></button>
</div></div>`;

const quickAdd = `<div class="omni-add"><button type="button" class="omni-add-fab" aria-label="Quick add">+</button></div>`;

const names = ['Aaron', 'Meg', 'Maya', 'Theo'];

const chores = (members: number) => `<div class="chores-view">
  <header class="chores-view-header"><h1 class="chores-view-title">Chores</h1></header>
  <div class="chores-family-grid">${names.slice(0, members).map((name) => `<section class="chores-member-col">
    <div class="chores-member-col-list"></div>
    <button type="button" class="chores-member-add-btn">Add chore for ${name}</button>
  </section>`).join('')}</div>
</div>`;

const photoFrame = `<div class="photo-frame" style="height:100%"><div class="photo-frame-overlay">
  <div class="photo-frame-clock">10:30 AM</div>
  <div class="photo-frame-date">Wednesday, June 17</div>
  <div class="photo-frame-weather">72° Sunny</div>
</div></div>`;

const tasks = Array.from({ length: 12 }, (_, i) => `<li class="task-checklist-item">
  <button type="button" class="task-checkbox" aria-label="Complete task ${i + 1}"><span class="task-checkbox-box"></span></button>
  <span class="task-checklist-label"><span class="task-checklist-name">Task ${i + 1}</span></span>
  <span class="task-checklist-assignees"><span class="task-checklist-assignee"><span class="task-checklist-assignee-name">Maya</span></span></span>
</li>`).join('');

const taskList = `<section class="dash-sidebar-section"><h3 class="dash-sidebar-heading">Tasks</h3><ul class="task-checklist">${tasks}</ul></section>`;

const dashboard = `<div class="dashboard dashboard--default">
  <div class="dash-topbar"></div><main class="dash-main"></main><aside class="dash-sidebar">${taskList}</aside>
</div>`;

const classicDashboard = `<div class="dashboard dashboard--classic">
  <div class="dash-topbar"></div>
  <main class="dash-classic">
    <section class="dash-classic-col"></section><section class="dash-classic-col"></section>
    <aside class="dash-classic-col dash-classic-sidebar">${taskList}</aside>
  </main>
</div>`;

const page = (body: string, htmlClass = '') => `<!doctype html><html class="${htmlClass}"><head><style>${css}</style></head><body>${body}</body></html>`;

const shell = (view: string, { voiceOn = true, floats = voice, picture = false } = {}) => page(`
  <div class="beacon beacon--sidebar-left ${voiceOn ? 'beacon--voice' : ''} ${picture ? 'beacon--with-background' : ''}">
    <nav class="sidebar"></nav>
    <div class="beacon-main">${view}</div>
    ${floats}
  </div>`);

const kidSheet = `<div class="focus-view focus-view--younger focus-view--voice"><main class="focus-body"></main>
  <div class="focus-sheet-backdrop"><div class="focus-sheet" role="dialog">
    <button type="button" class="focus-sheet-close">Done</button>
  </div></div></div>${voice}`;

const kidBoard = (style: string) => `<div class="focus-view focus-view--${style} focus-view--voice"><main class="focus-body">
  <div class="focus-primary"><div class="focus-board">
    <div class="focus-board-main"><div style="height:900px;flex-shrink:0"></div></div>
    <button type="button" class="focus-oops">Oops, undo</button>
  </div></div>
</main></div>${voice}`;

const WALL = { width: 1280, height: 800 };
const TABLET = { width: 1024, height: 768 };
const PORTAL = { width: 1024, height: 600 };
const PORTAL_MINI = { width: 800, height: 531 };
const PHONE = { width: 390, height: 844 };
const SIZES = [WALL, TABLET, PORTAL, PORTAL_MINI, PHONE];

describe('floating controls', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
  });

  afterEach(cleanup);

  /** Views slide in when they mount. Measure where they come to rest. */
  const settle = (tab: Page) => tab.evaluate(() => {
    for (const animation of document.getAnimations()) animation.finish();
  });

  /** Overlaps as the view opens, plus any left once every scroller is at its end. */
  async function overlapsIn(html: string, viewport: { width: number; height: number }) {
    const context = await browser.newContext({ viewport });
    try {
      const tab = await context.newPage();
      await tab.setContent(html);
      await settle(tab);
      const check = `(${findFloatingOverlaps.toString()})(document, window)`;
      const opened = await tab.evaluate(check) as ReturnType<typeof findFloatingOverlaps>;
      await tab.evaluate(() => {
        for (const el of document.querySelectorAll('*')) el.scrollTop = el.scrollHeight;
      });
      const scrolled = await tab.evaluate(check) as ReturnType<typeof findFloatingOverlaps>;
      return [...opened, ...scrolled];
    } finally {
      await context.close();
    }
  }

  describe.each(SIZES)('at $width x $height', (viewport) => {
    it.each([
      ['Chores with one member', shell(chores(1))],
      ['Chores with four members', shell(chores(4))],
      ['Photo Frame', shell(photoFrame)],
      ['Dashboard', shell(dashboard, { floats: voice + quickAdd })],
      ['Dashboard without voice', shell(dashboard, { voiceOn: false, floats: quickAdd })],
      ['classic Dashboard', shell(classicDashboard, { floats: voice + quickAdd })],
      ['Dashboard over a picture', shell(dashboard, { floats: voice + quickAdd, picture: true })],
      ['classic Dashboard over a picture', shell(classicDashboard, { floats: voice + quickAdd, picture: true })],
      ['Kid Display, younger', page(kidBoard('younger'))],
      ['Kid Display, older', page(kidBoard('older'))],
      ['Make it mine sheet', page(kidSheet, 'floating-controls-hidden')],
    ])('%s keeps its controls clear', async (_name, html) => {
      expect(await overlapsIn(html, viewport)).toEqual([]);
    }, 30_000);
  });

  // Rows can happen to stop either side of the button, so also pin the edge itself.
  it.each([WALL, TABLET, PORTAL, PORTAL_MINI].flatMap((viewport) => [
    { ...viewport, layout: 'default', picture: false },
    { ...viewport, layout: 'default', picture: true },
    { ...viewport, layout: 'classic', picture: false },
    { ...viewport, layout: 'classic', picture: true },
  ]))('ends the $layout Dashboard sidebar above quick add at $width x $height, picture: $picture', async ({ width, height, layout, picture }) => {
    const context = await browser.newContext({ viewport: { width, height } });
    try {
      const tab = await context.newPage();
      await tab.setContent(shell(layout === 'classic' ? classicDashboard : dashboard, { floats: quickAdd, picture }));
      await settle(tab);
      const sidebar = await tab.locator('.dash-sidebar, .dash-classic-sidebar').boundingBox();
      const button = await tab.locator('.omni-add-fab').boundingBox();
      expect(sidebar!.y + sidebar!.height, '--quick-add-clearance is not applied').toBeLessThanOrEqual(button!.y);
    } finally {
      await context.close();
    }
  }, 30_000);

  it('reports a covered control, so an empty result means clear', async () => {
    const hits = await overlapsIn(page(kidSheet), PORTAL_MINI);
    expect(hits.map((hit) => hit.control)).toContain('button.focus-sheet-close "Done"');
  }, 30_000);

  it('still fits four chore columns on one row at 1280 x 800 with voice on', async () => {
    const context = await browser.newContext({ viewport: WALL });
    const tab = await context.newPage();
    await tab.setContent(shell(chores(4)));
    const tops = await tab.locator('.chores-member-col').evaluateAll((cols) => cols.map((col) => col.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
    await context.close();
  }, 30_000);

  it('hides the voice buttons only while a Make it mine sheet is open', () => {
    const hidden = () => document.documentElement.classList.contains('floating-controls-hidden');
    const sheet = <FocusMakeItMine color="#22c55e" avatar="🧒" buddy="beam" onChange={() => {}} onClose={() => {}} />;
    expect(hidden()).toBe(false);
    const first = render(sheet);
    const second = render(sheet);
    expect(hidden()).toBe(true);
    first.unmount();
    expect(hidden()).toBe(true);
    second.unmount();
    expect(hidden()).toBe(false);
  });

  it('marks both shells when the voice buttons are on screen', () => {
    const app = readFileSync(join(srcDir, 'App.tsx'), 'utf8');
    expect(app, 'the .beacon class that turns the voice gutters on').toContain("showVoiceAssist ? 'beacon--voice' : ''");
    expect(app, 'the Kid Display prop that turns them on').toContain('voiceButtons={showVoiceAssist}');
  });
});
