import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { chromium, type Browser } from 'playwright';

/**
 * The chores board is a grid of member columns on a wall tablet and a single
 * scrolling stack at max-width 768px. Three layout bugs lived in that CSS:
 * stacked columns were stuck at min-height 200px while the card list flexed
 * to nothing, landscape columns were so narrow that titles wrapped one word
 * per line and ran into the edit/delete icons, and columns that did not fit
 * were clipped at the right edge instead of wrapping (#380).
 */

const STYLES = path.resolve(__dirname, '../styles');
const FAMILY_CSS = path.join(STYLES, 'family.css');

function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`Rule "${selector}" not found in family.css`);
  return match[1];
}

describe('chores board layout', () => {
  const css = readFileSync(FAMILY_CSS, 'utf-8');

  it('keeps landscape columns wide enough for a multi-word title', () => {
    const body = ruleBody(css, '.chores-family-grid');
    expect(body).toMatch(/grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(260px,\s*100%\),\s*1fr\)\)/);
    expect(body).toMatch(/overflow-y:\s*auto/);
  });

  it('keeps the landscape card list scrolling inside a stretched column', () => {
    const column = ruleBody(css, '.chores-member-col');
    expect(column).toMatch(/min-height:\s*0/);
    expect(column).not.toMatch(/min-height:\s*200px/);
    const list = ruleBody(css, '.chores-member-col-list');
    expect(list).toMatch(/flex:\s*1/);
    expect(list).toMatch(/min-height:\s*0/);
    expect(list).toMatch(/overflow-y:\s*auto/);
  });

  it('lets a stacked column grow with its cards below 768px', () => {
    const parts = css.split('@media (max-width: 768px)');
    const tablet = parts[parts.length - 1];
    expect(tablet, 'trailing tablet media query not found').toMatch(/\.chores-member-col-list/);
    const column = tablet.match(/\.chores-member-col\s*\{([^}]*)\}/);
    const list = tablet.match(/\.chores-member-col-list\s*\{([^}]*)\}/);
    expect(column, 'stacked column override missing').toBeTruthy();
    expect(list, 'stacked list override missing').toBeTruthy();
    expect(column![1]).toMatch(/height:\s*auto/);
    expect(column![1]).not.toMatch(/min-height:\s*200px/);
    expect(column![1]).toMatch(/min-height:\s*auto/);
    expect(list![1]).toMatch(/flex:\s*none/);
    expect(list![1]).toMatch(/overflow:\s*visible/);
    expect(tablet).toMatch(/grid-template-columns:\s*1fr/);
    expect(tablet).toMatch(/grid-auto-rows:\s*max-content/);
  });

  it('gives the chore title the leftover row and keeps icons from shrinking', () => {
    const title = ruleBody(css, '.chore-card-title');
    expect(title).toMatch(/min-width:\s*0/);
    expect(title).toMatch(/flex:\s*1/);
    expect(title).toMatch(/overflow-wrap:\s*break-word/);
    const icon = ruleBody(css, '.chore-card-icon');
    expect(icon).toMatch(/flex-shrink:\s*0/);
    const actions = ruleBody(css, '.chore-card-actions');
    expect(actions).toMatch(/flex-shrink:\s*0/);
    const name = ruleBody(css, '.chore-card-name');
    expect(name).toMatch(/min-width:\s*0/);
  });
});

function boardHtml(members: number): string {
  const css = ['tokens.css', 'beacon.css', 'dashboard.css', 'family.css']
    .map((name) => readFileSync(path.join(STYLES, name), 'utf-8'))
    .join('\n');
  const card = `<div class="chore-card">
    <div class="chore-card-left"><div class="chore-card-avatar">A</div></div>
    <div class="chore-card-body">
      <span class="chore-card-name"><span class="chore-card-title">Water the plants</span></span>
    </div>
    <button type="button" class="chore-checkbox" aria-label="Complete"></button>
  </div>`;
  const columns = Array.from({ length: members }, (_, i) => `<section class="chores-member-col">
    <div class="dash-member-header">
      <span class="dash-member-avatar">M</span><span class="dash-member-name">Member ${i + 1}</span>
    </div>
    <div class="chores-member-col-list"><div class="chores-list">${card.repeat(6)}</div></div>
    <button type="button" class="chores-member-add-btn">Add chore for Member ${i + 1}</button>
  </section>`).join('');
  return `<!doctype html>
    <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>${css}</style>
      </head>
      <body style="margin:0;height:100vh">
        <div class="beacon beacon--sidebar-left" style="height:100%">
          <aside class="sidebar sidebar--desktop"></aside>
          <div class="beacon-main" style="height:100%;min-height:0">
            <div class="chores-view">
              <header class="chores-view-header"><h1 class="chores-view-title">Chores</h1></header>
              <div class="chores-family-grid">${columns}</div>
            </div>
          </div>
        </div>
      </body>
    </html>`;
}

describe('chores board rendered columns', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
  });

  async function measure(width: number, height: number, members: number) {
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      await page.setContent(boardHtml(members));
      return await page.evaluate(() => {
        const grid = document.querySelector('.chores-family-grid')!;
        const box = grid.getBoundingClientRect();
        const columns = [...grid.querySelectorAll('.chores-member-col')];
        const last = columns[columns.length - 1];
        const rects = columns.map((col) => {
          const r = col.getBoundingClientRect();
          return { top: r.top, right: r.right, width: r.width, height: r.height };
        });
        const lastHeaderBottom = last.querySelector('.dash-member-header')!.getBoundingClientRect().bottom;
        grid.scrollTop = grid.scrollHeight;
        return {
          clientWidth: grid.clientWidth,
          scrollWidth: grid.scrollWidth,
          right: box.right,
          bottom: box.bottom,
          height: box.height,
          rects,
          rows: new Set(rects.map((r) => Math.round(r.top))).size,
          lastHeaderBottom,
          lastBottomAfterScroll: last.getBoundingClientRect().bottom,
        };
      });
    } finally {
      await page.close();
    }
  }

  it.each([
    { width: 800, height: 531, members: 3 },
    { width: 800, height: 531, members: 4 },
    { width: 800, height: 531, members: 5 },
    { width: 1024, height: 600, members: 4 },
    { width: 1280, height: 800, members: 5 },
  ])('wraps $members members instead of clipping them at $width x $height', async ({ width, height, members }) => {
    const board = await measure(width, height, members);
    expect(board.rects).toHaveLength(members);
    expect(board.scrollWidth).toBeLessThanOrEqual(board.clientWidth);
    for (const rect of board.rects) {
      expect(rect.right).toBeLessThanOrEqual(board.right + 1);
      expect(rect.width).toBeGreaterThanOrEqual(260);
    }
    expect(board.rows).toBeGreaterThan(1);
    expect(board.lastBottomAfterScroll, 'last column reachable').toBeLessThanOrEqual(board.bottom + 1);
  }, 30_000);

  it('shows the third member name without scrolling at 800 x 531', async () => {
    const board = await measure(800, 531, 3);
    expect(board.rects[2].right).toBeLessThanOrEqual(board.right + 1);
    expect(board.lastHeaderBottom).toBeLessThanOrEqual(board.bottom);
  }, 30_000);

  it.each([
    { width: 800, height: 531, members: 2 },
    { width: 1280, height: 800, members: 3 },
    { width: 1280, height: 800, members: 4 },
  ])('keeps $members members on one full-height row at $width x $height', async ({ width, height, members }) => {
    const board = await measure(width, height, members);
    expect(board.rows).toBe(1);
    expect(board.scrollWidth).toBeLessThanOrEqual(board.clientWidth);
    for (const rect of board.rects) {
      expect(Math.abs(rect.height - board.height)).toBeLessThanOrEqual(1);
    }
  }, 30_000);
});
