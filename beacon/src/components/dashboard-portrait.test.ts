import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), '../styles');
const css = ['tokens.css', 'beacon.css', 'dashboard.css']
  .map((name) => readFileSync(join(stylesDir, name), 'utf8'))
  .join('\n');

/**
 * Portrait stacks the per-person columns into a fixed-height dashboard.
 * .dash-member-events is a flex item (flex: 1 → basis 0%, shrink 1) with
 * min-height: 0 and overflow-y: auto, so each row's list shrinks to a few
 * pixels and clips the card to a colored strip. The card's own box stays
 * tall; the readable content height is whatever that list still shows.
 */
function card(title: string): string {
  return `<div class="event-card" style="background:#bfdbfe;border-left:4px solid #3b82f6">
    <span class="event-card-calendar">Calendar</span>
    <span class="event-card-title">${title}</span>
    <span class="event-card-time">9:00 AM - 10:00 AM</span>
  </div>`;
}

function member(name: string, titles: string[]): string {
  return `<section class="dash-member-col">
    <button type="button" class="dash-member-header">
      <span class="dash-member-avatar">${name.slice(0, 1)}</span>
      <span class="dash-member-name">${name}</span>
    </button>
    <div class="dash-member-events">${titles.map(card).join('')}</div>
  </section>`;
}

function dashboardHtml(members: string): string {
  return `<!doctype html>
    <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>${css}</style>
      </head>
      <body>
        <div id="root">
          <div class="beacon beacon--sidebar-left">
            <aside class="sidebar sidebar--desktop"></aside>
            <div class="beacon-main">
              <div class="dashboard">
                <div class="dash-topbar">
                  <div class="dash-topbar-time">10:30 AM</div>
                  <div class="dash-topbar-date">Wednesday, June 17</div>
                </div>
                <main class="dash-main">
                  <div class="dash-family-grid" style="--member-count:5">${members}</div>
                </main>
                <aside class="dash-sidebar">
                  <section>
                    <h3 class="dash-sidebar-heading">Menu</h3>
                    <ul class="dash-menu-list">
                      <li class="dash-menu-item"><span class="dash-menu-name">Blueberry pancakes</span></li>
                      <li class="dash-menu-item"><span class="dash-menu-name">Turkey sandwiches</span></li>
                      <li class="dash-menu-item"><span class="dash-menu-name">Veggie tacos</span></li>
                      <li class="dash-menu-item"><span class="dash-menu-name">Apple slices</span></li>
                    </ul>
                  </section>
                  <section>
                    <h3 class="dash-sidebar-heading">Tasks</h3>
                    <ul class="task-checklist">
                      <li class="task-checklist-item"><span class="task-checklist-name">Make the bed</span></li>
                      <li class="task-checklist-item"><span class="task-checklist-name">Feed the dog</span></li>
                    </ul>
                  </section>
                </aside>
              </div>
            </div>
          </div>
        </div>
      </body>
    </html>`;
}

const portraitMembers = [
  member('Alex', ['Team standup', 'Grocery run']),
  member('Jordan', ['Library volunteering']),
  member('Sam', ['Soccer practice']),
  member('Riley', ['Piano lesson']),
  member('Other', ['Family meeting']),
].join('');

interface Reading {
  title: string | null;
  cardHeight: number;
  titleHeight: number;
  timeHeight: number;
  titleVisible: number;
  timeVisible: number;
}

async function readCards(page: Page): Promise<Reading[]> {
  return page.evaluate(() => {
    const visibleHeight = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      let top = rect.top;
      let bottom = rect.bottom;
      let node = el.parentElement;
      while (node) {
        if (getComputedStyle(node).overflowY !== 'visible') {
          const box = node.getBoundingClientRect();
          top = Math.max(top, box.top);
          bottom = Math.min(bottom, box.bottom);
        }
        node = node.parentElement;
      }
      return Math.max(0, bottom - top);
    };

    return [...document.querySelectorAll('.event-card')].map((node) => {
      const card = node as HTMLElement;
      card.scrollIntoView({ block: 'center', inline: 'nearest' });
      const title = card.querySelector('.event-card-title') as HTMLElement;
      const time = card.querySelector('.event-card-time') as HTMLElement;
      const titleBox = title.getBoundingClientRect();
      const timeBox = time.getBoundingClientRect();
      return {
        title: title.textContent,
        cardHeight: card.clientHeight,
        titleHeight: titleBox.height,
        timeHeight: timeBox.height,
        titleVisible: visibleHeight(title),
        timeVisible: visibleHeight(time),
      };
    });
  });
}

function expectReadable(reading: Reading) {
  expect(reading.cardHeight, reading.title ?? 'event card').toBeGreaterThan(0);
  expect(reading.titleHeight, reading.title ?? 'title').toBeGreaterThan(8);
  expect(reading.timeHeight, reading.title ?? 'time').toBeGreaterThan(8);
  expect(reading.titleVisible, `${reading.title} title`).toBeGreaterThan(8);
  expect(reading.timeVisible, `${reading.title} time`).toBeGreaterThan(8);
  expect(reading.titleHeight - reading.titleVisible, `${reading.title} title clipped`).toBeLessThanOrEqual(1);
  expect(reading.timeHeight - reading.timeVisible, `${reading.title} time clipped`).toBeLessThanOrEqual(1);
}

describe('dashboard portrait event cards', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
  });

  it.each([
    // 800 stays side by side (above the 768px stack). 768 and 412 stack.
    { width: 800, height: 1280 },
    { width: 768, height: 1024 },
    { width: 412, height: 915 },
  ])('keeps title and time readable at $width x $height', async ({ width, height }) => {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    await page.setContent(dashboardHtml(portraitMembers));

    const readings = await readCards(page);
    expect(readings.length).toBe(6);
    for (const reading of readings) expectReadable(reading);
    await context.close();
  }, 30_000);

  it('still scrolls a long column in landscape instead of growing the page', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const titles = Array.from({ length: 12 }, (_, index) => `Event ${index + 1}`);
    await page.setContent(dashboardHtml(member('Alex', titles)));

    const metrics = await page.evaluate(() => {
      const events = document.querySelector('.dash-member-events') as HTMLElement;
      const dash = document.querySelector('.dashboard') as HTMLElement;
      return {
        eventsOverflow: events.scrollHeight - events.clientHeight,
        dashOverflow: dash.scrollHeight - dash.clientHeight,
      };
    });
    expect(metrics.eventsOverflow).toBeGreaterThan(40);
    expect(metrics.dashOverflow).toBeLessThanOrEqual(1);

    const readings = await readCards(page);
    expect(readings.length).toBe(12);
    expectReadable(readings[0]);
    await context.close();
  }, 30_000);
});
