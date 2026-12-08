import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const focusCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../styles/focus.css'),
  'utf8',
);

/**
 * The Kid Display list is a column of cards inside a fixed-height flex view.
 * .focus-card uses overflow:hidden, which lets a flex item shrink to nothing
 * and clip the rows, so .focus-body never becomes a scrollport. Swipes then
 * do nothing while taps on the visible rows still land. This loads the real
 * stylesheet at a Samsung A54 size (412x915) with touch enabled.
 */
function rows(label: string, count: number): string {
  return Array.from({ length: count }, (_, index) => (
    `<li><button type="button" class="focus-check-row">${label} ${index + 1}</button></li>`
  )).join('');
}

function kidDisplayHtml(): string {
  return `<!doctype html>
    <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>
          html, body, #root { height: 100%; margin: 0; overflow: hidden; }
          ${focusCss}
        </style>
      </head>
      <body>
        <div id="root">
          <div class="focus-view">
            <header class="focus-header">
              <div class="focus-member">
                <span class="focus-avatar">🧒</span>
                <div>
                  <div class="focus-greeting">Good morning,</div>
                  <div class="focus-name">Sam</div>
                </div>
              </div>
              <div class="focus-clock">
                <div class="focus-time">7:30 AM</div>
                <div class="focus-date">Tuesday, December 8</div>
              </div>
            </header>
            <main class="focus-body">
              <section class="focus-card">
                <header class="focus-card-header"><h2 class="focus-card-title">Morning routine</h2></header>
                <ul class="focus-checklist">${rows('Routine', 4)}</ul>
              </section>
              <section class="focus-card">
                <header class="focus-card-header"><h2 class="focus-card-title">Chores</h2></header>
                <ul class="focus-checklist">${rows('Chore', 10)}</ul>
              </section>
            </main>
          </div>
        </div>
      </body>
    </html>`;
}

describe('Kid Display phone scroll', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
  });

  it('scrolls ten chores at a 412x915 touch viewport', async () => {
    const context = await browser.newContext({
      viewport: { width: 412, height: 915 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2.625,
    });
    const page = await context.newPage();
    await page.setContent(kidDisplayHtml());

    const before = await page.evaluate(() => {
      const body = document.querySelector('.focus-body') as HTMLElement;
      const cards = [...document.querySelectorAll('.focus-card')] as HTMLElement[];
      return {
        bodyOverflow: body.scrollHeight - body.clientHeight,
        clippedCards: cards.filter((card) => card.scrollHeight - card.clientHeight > 1).length,
      };
    });
    expect(before.clippedCards).toBe(0);
    expect(before.bodyOverflow).toBeGreaterThan(40);

    const box = await page.locator('.focus-body').boundingBox();
    expect(box).not.toBeNull();
    const session = await page.context().newCDPSession(page);
    await session.send('Input.synthesizeScrollGesture', {
      x: box!.x + box!.width / 2,
      y: box!.y + 160,
      yDistance: -320,
      speed: 800,
    });
    const scrollTop = await page.evaluate(() => (
      (document.querySelector('.focus-body') as HTMLElement).scrollTop
    ));
    expect(scrollTop).toBeGreaterThan(40);
    await context.close();
  }, 30_000);
});
