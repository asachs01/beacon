import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHROME_TEXT,
  DASHBOARD_PICTURE_TEXT,
  composite,
  contrastRatio,
  findLowContrastText,
  parseCssColor,
} from '../../bombadil/contrast';

const ALL = 'body *';
const SLATE = 'background-color: rgb(15, 23, 42)';
const GRAY = 'color: rgb(107, 114, 128)';

function scan(html: string, selector = ALL) {
  document.body.innerHTML = html;
  return findLowContrastText(document, window, selector);
}

beforeEach(() => {
  // jsdom has no layout, so give every element an on-screen box.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 100, 20));
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('contrast math', () => {
  it('matches the ratios reported in #426 and #427', () => {
    const ratio = (text: string, background: string) => (
      contrastRatio(parseCssColor(text)!, parseCssColor(background)!)
    );
    expect(ratio('rgb(107, 114, 128)', 'rgb(30, 41, 59)')).toBeCloseTo(3.03, 2);
    expect(ratio('rgb(107, 114, 128)', 'rgb(15, 23, 42)')).toBeCloseTo(3.69, 2);
    expect(ratio('rgb(34, 197, 94)', 'rgb(248, 250, 252)')).toBeCloseTo(2.18, 2);
    expect(ratio('rgb(255, 255, 255)', 'rgb(34, 197, 94)')).toBeCloseTo(2.28, 2);
    expect(ratio('rgb(0, 0, 0)', 'rgb(255, 255, 255)')).toBeCloseTo(21, 5);
  });

  it('parses the color forms browsers compute', () => {
    expect(parseCssColor('rgba(1, 2, 3, 0.5)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(parseCssColor('color(srgb 1 0 0 / 0.25)')).toEqual({ r: 255, g: 0, b: 0, a: 0.25 });
    expect(parseCssColor('transparent')?.a).toBe(0);
    expect(parseCssColor('color(display-p3 1 0 0)')).toBeNull();
  });

  it('blends a translucent layer', () => {
    expect(composite({ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0, a: 1 }))
      .toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 });
  });
});

describe('findLowContrastText', () => {
  it('flags text under 4.5:1 and passes text above it', () => {
    const hits = scan(`<div style="${SLATE}"><span class="low" style="${GRAY}">Menu</span>
      <span class="ok" style="color: rgb(139, 154, 176)">Tasks</span></div>`);
    expect(hits).toMatchObject([{ label: 'span.low', text: 'Menu', ratio: 3.69 }]);
  });

  it('blends translucent ancestors into the background', () => {
    const hits = scan(`<div style="background-color: rgb(255, 255, 255)">
      <div style="background-color: rgba(0, 0, 0, 0.5)"><span style="color: rgb(255, 255, 255)">Blend</span></div></div>`);
    expect(hits).toMatchObject([{ background: 'rgb(128, 128, 128)' }]);
  });

  it('allows 3:1 for large text only', () => {
    const text = (size: number, weight: number) => scan(
      `<div style="${SLATE}"><span style="${GRAY}; font-size: ${size}px; font-weight: ${weight}">Big</span></div>`,
    ).length;
    expect(text(24, 400)).toBe(0);
    expect(text(19, 700)).toBe(0);
    expect(text(19, 400)).toBe(1);
  });

  it.each([
    ['aria-hidden', `<span aria-hidden="true" style="${GRAY}">x1</span>`],
    ['hidden visibility', `<span style="${GRAY}; visibility: hidden">x1</span>`],
    ['display none', `<div style="display: none"><span style="${GRAY}">x1</span></div>`],
    ['faded ancestor', `<div style="opacity: 0.5"><span style="${GRAY}">x1</span></div>`],
    ['transparent text', '<span style="color: transparent">x1</span>'],
    ['disabled control', `<button disabled style="${GRAY}">x1</button>`],
    ['glyph without letters', `<span style="${GRAY}">•</span>`],
    ['ancestor image', `<div style="background-image: linear-gradient(red, blue)"><span style="${GRAY}">x1</span></div>`],
  ])('ignores %s', (_name, html) => {
    expect(scan(`<div style="${SLATE}">${html}</div>`)).toEqual([]);
  });

  it('ignores zero-size text', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 0, 0));
    expect(scan(`<div style="${SLATE}"><span style="${GRAY}">x1</span></div>`)).toEqual([]);
  });

  it('assumes the worst pixel behind text on the dashboard picture, and honors a scrim', () => {
    const page = (scrim: string) => `<div class="beacon--with-background">
      <div class="beacon-background" style="background-color: rgb(248, 250, 252)">
        <div class="beacon-background-image" style="opacity: 0.85"></div></div>
      <div class="dashboard"><div style="${scrim}">
        <span class="dash-topbar-date" style="color: rgb(15, 23, 42)">Friday</span></div></div></div>`;
    expect(scan(page(''), DASHBOARD_PICTURE_TEXT)).toMatchObject([{ label: 'span.dash-topbar-date' }]);
    expect(scan(page('background-color: rgba(248, 250, 252, 0.71)'), DASHBOARD_PICTURE_TEXT)).toEqual([]);
  });
});

describe('checked selectors', () => {
  it('covers the surfaces named in #426 and #427', () => {
    for (const selector of [
      '.sidebar-icon-label',
      '.dash-menu-type',
      '.dash-sidebar-heading',
      '.week-time-label',
      '.meals-cell.is-empty',
      '.timer-custom-label',
      '.chore-card-value',
      '.timer-btn--play',
    ]) expect(CHROME_TEXT).toContain(selector);
  });

  it('finds the Start label and the chore reward in their real markup', () => {
    const hits = scan(`<div style="background-color: rgb(248, 250, 252)">
      <button class="timer-btn timer-btn--play" style="background-color: rgb(34, 197, 94); color: rgb(255, 255, 255)">
        <span style="color: rgb(255, 255, 255)">Start</span></button>
      <div class="chore-card-meta"><span class="chore-card-value" style="color: rgb(34, 197, 94)">$1.00</span></div>
    </div>`, CHROME_TEXT);
    expect(hits.map((hit) => [hit.text, hit.ratio])).toEqual([['$1.00', 2.18], ['Start', 2.28]]);
  });

  it('leaves the accent-colored active nav label out', () => {
    const html = (active: string) => `<div style="${SLATE}"><button class="sidebar-icon ${active}">
      <span class="sidebar-icon-label" style="${GRAY}">Chores</span></button></div>`;
    expect(scan(html(''), CHROME_TEXT)).toHaveLength(1);
    expect(scan(html('sidebar-icon--active'), CHROME_TEXT)).toEqual([]);
  });
});
