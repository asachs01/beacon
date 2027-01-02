/**
 * WCAG AA text contrast for the Bombadil specs.
 *
 * Kept free of Bombadil imports so vitest can exercise the same code
 * (`src/styles/bombadil-contrast.test.ts`). Every skip below is listed in
 * bombadil/FALSE_ALARMS.md; update both together.
 */

export type Rgba = { r: number; g: number; b: number; a: number };

export type LowContrastHit = {
  label: string;
  text: string;
  ratio: number;
  color: string;
  background: string;
};

/** WCAG AA for normal-size text. */
export const MIN_TEXT_CONTRAST = 4.5;
/** WCAG AA for large text: 24px and up, or 18.66px and up when bold. */
export const MIN_LARGE_TEXT_CONTRAST = 3;

const NAV_TEXT = [
  '.sidebar-icon:not(.sidebar-icon--active) .sidebar-icon-label',
  '.mobile-tab:not(.mobile-tab--active) .mobile-tab-label',
];

const DASHBOARD_TEXT = [
  '.dash-topbar-time',
  '.dash-topbar-date',
  '.dash-sidebar-heading',
  '.dash-menu-type',
  '.dash-menu-name',
  '.dashboard-section-title',
  '.dashboard-empty',
  '.dash-member-empty',
  '.dash-week-day-label',
  '.dash-week-empty',
  '.task-checklist-empty',
  '.task-checklist-name',
];

/** The named interface text, checked when no dashboard picture is set. */
export const CHROME_TEXT = [
  ...NAV_TEXT,
  ...DASHBOARD_TEXT,
  '.header-date',
  '.week-header-day:not(.week-header-day--today) .week-header-day-name',
  '.week-time-label',
  '.cal-sidebar-heading',
  '.cal-sidebar-empty',
  '.meals-grid th:not(.is-today)',
  '.meals-cell.is-empty',
  '.chore-card-value',
  '.chores-progress-text',
  '.timer-mode-btn',
  '.timer-custom-label',
  '.timer-btn--play',
  '.timer-btn--play *',
].join(', ');

/** Checked while a dashboard picture is set. Names lose their member color there. */
export const DASHBOARD_PICTURE_TEXT = [
  ...NAV_TEXT,
  ...[
    ...DASHBOARD_TEXT,
    '.dash-member-name',
    '.task-checklist-assignee-name',
  ].map((selector) => `.dashboard ${selector}`),
].join(', ');

const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };

/** Parse a computed color: `rgb()`, `rgba()`, or the `color(srgb ...)` that color-mix() yields. */
export function parseCssColor(value: string): Rgba | null {
  const text = value.trim().toLowerCase();
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const match = /^(rgba?|color)\(\s*(srgb\s+)?([^)]+)\)$/.exec(text);
  if (!match) return null;
  const isSrgb = match[1] === 'color';
  if (isSrgb && !match[2]) return null;
  const parts = match[3].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const numbers = parts.map((part) => (
    part === 'none' ? 0 : part.endsWith('%') ? Number(part.slice(0, -1)) / 100 : Number(part)
  ));
  if (numbers.some((n) => !Number.isFinite(n))) return null;
  const scale = isSrgb ? 255 : 1;
  return {
    r: numbers[0] * scale,
    g: numbers[1] * scale,
    b: numbers[2] * scale,
    a: numbers[3] ?? 1,
  };
}

/** Paint `top` over `bottom`. */
export function composite(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (t: number, b: number) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
}

function luminance({ r, g, b }: Rgba): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2 contrast of `text` on an opaque `background`. */
export function contrastRatio(text: Rgba, background: Rgba): number {
  const a = luminance(composite(text, background));
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * What the dashboard picture can look like at its chosen strength. The pixels
 * are unknown, so return the darkest and lightest results; text has to clear
 * the threshold on both.
 */
export function pictureExtremes(base: Rgba, strength: number): Rgba[] {
  return [BLACK, WHITE].map((pixel) => composite({ ...pixel, a: strength }, base));
}

function describe(el: Element): string {
  const classes = String(el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean);
  return [el.tagName.toLowerCase(), ...classes.slice(0, 2)].join('.');
}

function directText(el: Element): string {
  let text = '';
  for (const node of el.childNodes) {
    if (node.nodeType === 3) text += node.nodeValue || '';
  }
  return text.replace(/\s+/g, ' ').trim();
}

/** Elements mid-transition report in-between colors, not a resting state. */
function animatingElements(document: Document): Set<Element> {
  const targets = new Set<Element>();
  if (typeof document.getAnimations !== 'function') return targets;
  for (const animation of document.getAnimations()) {
    if (animation.playState !== 'running') continue;
    const target = (animation.effect as KeyframeEffect | null)?.target;
    if (target) targets.add(target);
  }
  return targets;
}

/**
 * Visible text inside `selector` whose contrast is under WCAG AA.
 * Returns the worst offender for each element label and color pair.
 */
export function findLowContrastText(
  document: Document,
  window: Window,
  selector: string,
): LowContrastHit[] {
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (el: Element) => {
    let style = styles.get(el);
    if (!style) {
      style = window.getComputedStyle(el);
      styles.set(el, style);
    }
    return style;
  };
  const animating = animatingElements(document);

  const picture = document.querySelector('.beacon-background');
  const pictureImage = document.querySelector('.beacon-background-image');
  const pictureBase = picture ? parseCssColor(styleOf(picture).backgroundColor) : null;
  const pictureStrength = pictureImage ? Number(styleOf(pictureImage).opacity) : 0;

  /** Opaque colors that may sit behind `el`, or null when they cannot be known. */
  const backdropsOf = (el: Element): Rgba[] | null => {
    const layers: Rgba[] = [];
    let bases: Rgba[] = [WHITE];
    for (let node: Element | null = el; node; node = node.parentElement) {
      const style = styleOf(node);
      if (style.backgroundImage && style.backgroundImage !== 'none') return null;
      const color = parseCssColor(style.backgroundColor);
      if (!color) return null;
      if (color.a >= 1) {
        bases = [color];
        break;
      }
      if (color.a > 0) layers.push(color);
      if (pictureBase && node.classList.contains('beacon--with-background')) {
        bases = pictureExtremes(pictureBase, pictureStrength);
        break;
      }
    }
    return bases.map((base) => layers.reduceRight((below, layer) => composite(layer, below), base));
  };

  const isSkipped = (el: Element): boolean => {
    if (el.closest('[aria-hidden="true"], [hidden], [inert], script, style, noscript, svg')) return true;
    if (el.closest(':disabled, [aria-disabled="true"]')) return true;
    const own = styleOf(el);
    if (own.visibility !== 'visible') return true;
    for (let node: Element | null = el; node; node = node.parentElement) {
      if (animating.has(node)) return true;
      const style = styleOf(node);
      if (style.display === 'none' || Number(style.opacity) < 1) return true;
    }
    const rect = el.getBoundingClientRect();
    return rect.width <= 1 || rect.height <= 1
      || rect.right <= 0 || rect.bottom <= 0
      || rect.left >= window.innerWidth || rect.top >= window.innerHeight;
  };

  const worst = new Map<string, LowContrastHit>();
  for (const el of document.querySelectorAll(selector)) {
    const text = directText(el);
    // Emoji and bare punctuation are glyphs, not text that has to be read.
    if (!/[\p{L}\p{N}]/u.test(text) || isSkipped(el)) continue;
    const style = styleOf(el);
    const color = parseCssColor(style.color);
    if (!color || color.a === 0) continue;
    const backdrops = backdropsOf(el);
    if (!backdrops) continue;

    const size = parseFloat(style.fontSize);
    const isLarge = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    const minimum = isLarge ? MIN_LARGE_TEXT_CONTRAST : MIN_TEXT_CONTRAST;
    for (const backdrop of backdrops) {
      const ratio = contrastRatio(color, backdrop);
      if (ratio >= minimum) continue;
      const label = describe(el);
      const key = `${label}|${style.color}`;
      const known = worst.get(key);
      if (known && known.ratio <= ratio) continue;
      worst.set(key, {
        label,
        text: text.slice(0, 40),
        ratio: Math.round(ratio * 100) / 100,
        color: style.color,
        background: `rgb(${Math.round(backdrop.r)}, ${Math.round(backdrop.g)}, ${Math.round(backdrop.b)})`,
      });
    }
  }
  return [...worst.values()].sort((a, b) => a.ratio - b.ratio);
}
