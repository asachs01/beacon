/**
 * Deslop checks for the marketing front page (`/`).
 * Audits source copy/CSS and, when present, built dist/index.html.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const docsSiteRoot = path.resolve(here, '../..');

const BANNED_MARKETING_WORDS = /\b(secure|private|encrypted)\b/i;
/**
 * Standalone zero-padded step labels like "01" / "02".
 * Not preceded by a word char or "." (skips v1.05 and asachs01); not followed by digit or ".".
 */
const ZERO_PADDED_STEP = /(?<![\w.])0[1-9](?![\d.])/;
const MIDDLE_DOT_SEP = /\S\s*·\s*\S/;
const PIPE_WORD_SEP = /[A-Za-z0-9]\s+\|\s+[A-Za-z0-9]/;
const BARE_SKYLIGHT = /\bSkylight\b(?!\s+Calendar)/;
const SPARKLE = /(?:sparkle|✨|✦|✧)/i;

/** Selectors whose solid-ish chrome fills may use gradients without counting as decoration. */
const DEVICE_CHROME_SELECTOR = /product-showcase__(?:bezel|device|chin|sensor|home|screen)\b/;

export function stripNonVisibleHtml(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<code\b[\s\S]*?<\/code>/gi, ' ')
    .replace(/<pre\b[\s\S]*?<\/pre>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findViolationsInText(text, label) {
  const findings = [];
  if (MIDDLE_DOT_SEP.test(text)) {
    findings.push(`${label}: middle-dot word separator (·)`);
  }
  if (PIPE_WORD_SEP.test(text)) {
    findings.push(`${label}: pipe word separator (|)`);
  }
  if (ZERO_PADDED_STEP.test(text)) {
    findings.push(`${label}: zero-padded step numbering (01/02/…)`);
  }
  if (BARE_SKYLIGHT.test(text)) {
    findings.push(`${label}: bare "Skylight" without "Calendar"`);
  }
  if (BANNED_MARKETING_WORDS.test(text)) {
    findings.push(`${label}: banned marketing word (secure/private/encrypted)`);
  }
  if (SPARKLE.test(text)) {
    findings.push(`${label}: sparkle / decorative star character`);
  }
  return findings;
}

/** Split a CSS gradient argument list on top-level commas (nested () kept intact). */
function splitTopLevel(args) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < args.length; i += 1) {
    const ch = args[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(args.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(args.slice(start).trim());
  return parts.filter(Boolean);
}

/** Normalize a gradient stop to its color token (drop position / angle crumbs). */
function stopColor(stop) {
  const trimmed = stop.trim();
  // Skip pure angle / side-or-corner / size keywords that aren't color stops.
  if (/^(?:to\s|from\s|at\s|-?[\d.]+(?:deg|turn|rad|grad)\b)/i.test(trimmed)) return null;
  if (/^(?:circle|ellipse|closest-|farthest-|[\d.]+%)\b/i.test(trimmed) && !/^(?:#|rgb|hsl|hwb|lab|lch|oklab|oklch|color|var|color-mix)/i.test(trimmed)) {
    return null;
  }
  // Drop trailing position(s): "red 20%" / "#fff 0% 50%" / "rgb(0 0 0) 40%"
  const color = trimmed
    .replace(/(?:\s+-?[\d.]+%|\s+-?[\d.]+(?:px|em|rem|vh|vw))+(\s|$)/g, '$1')
    .replace(/\s+-?[\d.]+%(?:\s+-?[\d.]+%)?\s*$/, '')
    .trim();
  return color || null;
}

export function gradientHasMultipleColors(gradientArgs) {
  const colors = splitTopLevel(gradientArgs)
    .map(stopColor)
    .filter(Boolean)
    .map((c) => c.replace(/\s+/g, ' ').toLowerCase());
  if (colors.length <= 1) return false;
  return new Set(colors).size > 1;
}

/** Find (linear|radial)-gradient(...) calls with balanced parentheses. */
export function findGradientCalls(css) {
  const calls = [];
  const re = /(linear|radial)-gradient\s*\(/gi;
  let match;
  while ((match = re.exec(css)) !== null) {
    const open = match.index + match[0].length - 1;
    let depth = 0;
    let end = -1;
    for (let i = open; i < css.length; i += 1) {
      if (css[i] === '(') depth += 1;
      else if (css[i] === ')') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end < 0) continue;
    const full = css.slice(match.index, end + 1);
    const args = css.slice(open + 1, end);
    calls.push({ kind: match[1].toLowerCase(), full, args, index: match.index });
    re.lastIndex = end + 1;
  }
  return calls;
}

function ruleSelectorBefore(css, index) {
  const before = css.slice(0, index);
  const brace = before.lastIndexOf('{');
  if (brace < 0) return '';
  const prevClose = before.lastIndexOf('}', brace);
  return before.slice(prevClose + 1, brace).trim();
}

export function findViolationsInCss(css, label) {
  const findings = [];
  if (/text-transform:\s*uppercase/i.test(css)) {
    findings.push(`${label}: text-transform: uppercase`);
  }
  if (/\banimate-pulse\b/.test(css)) {
    findings.push(`${label}: animate-pulse`);
  }
  if (/\bbg-gradient-/.test(css)) {
    findings.push(`${label}: bg-gradient- class`);
  }
  if (/--home-glow/.test(css) || /box-shadow:\s*0\s+0\s+\d+px/.test(css)) {
    findings.push(`${label}: glow shadow / --home-glow`);
  }
  if (/backdrop-blur|filter:\s*blur\(/i.test(css)) {
    findings.push(`${label}: decorative blur`);
  }

  for (const call of findGradientCalls(css)) {
    const selector = ruleSelectorBefore(css, call.index);
    if (DEVICE_CHROME_SELECTOR.test(selector)) continue;
    if (!gradientHasMultipleColors(call.args)) continue;
    findings.push(`${label}: decorative ${call.kind}-gradient`);
  }
  return findings;
}

export function findViolationsInMarkup(source, label) {
  const findings = [];
  if (/\buppercase\b/.test(source)) {
    findings.push(`${label}: Tailwind uppercase class`);
  }
  if (/backdrop-blur/.test(source)) {
    findings.push(`${label}: backdrop-blur`);
  }
  if (/\banimate-pulse\b/.test(source)) {
    findings.push(`${label}: animate-pulse`);
  }
  if (/\bbg-gradient-/.test(source)) {
    findings.push(`${label}: bg-gradient-`);
  }
  if (/home-eyebrow|home-proof|home-reason__index|home-setup__number/.test(source)) {
    findings.push(`${label}: removed deslop UI class still present`);
  }
  // Text checks on markup exclude SVG path data and attribute noise.
  const withoutSvg = source.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ');
  findings.push(...findViolationsInText(withoutSvg, label));
  return findings;
}

export function auditHomeMarketingSurface({ root = docsSiteRoot } = {}) {
  const findings = [];
  const homePagePath = path.join(root, 'src/data/home-page.mjs');
  const homeCssPath = path.join(root, 'src/styles/home.css');
  const indexPath = path.join(root, 'src/pages/index.astro');
  const headerPath = path.join(root, 'src/components/Header.astro');
  const footerPath = path.join(root, 'src/components/Footer.astro');
  const distIndex = path.join(root, 'dist/index.html');

  const homePage = readFileSync(homePagePath, 'utf8');
  findings.push(...findViolationsInText(homePage, 'home-page.mjs'));
  if (/proofPoints|Get Started|daily signal/i.test(homePage)) {
    findings.push('home-page.mjs: leftover slogan / proof strip / Get Started CTA');
  }

  findings.push(...findViolationsInCss(readFileSync(homeCssPath, 'utf8'), 'home.css'));
  findings.push(...findViolationsInMarkup(readFileSync(indexPath, 'utf8'), 'index.astro'));
  findings.push(...findViolationsInMarkup(readFileSync(headerPath, 'utf8'), 'Header.astro'));
  findings.push(...findViolationsInText(readFileSync(footerPath, 'utf8'), 'Footer.astro'));

  if (existsSync(distIndex)) {
    const html = readFileSync(distIndex, 'utf8');
    // Scan the marketing main only — skip <title> "Page | Site" and chrome.
    const main = /<main\b[\s\S]*?<\/main>/i.exec(html)?.[0] || html;
    const visible = stripNonVisibleHtml(main);
    findings.push(...findViolationsInText(visible, 'dist/index.html visible text'));
    const mainWithoutSvg = main.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ');
    if (/\buppercase\b/.test(mainWithoutSvg)) {
      findings.push('dist/index.html: uppercase class in markup');
    }
    if (/backdrop-blur|animate-pulse|bg-gradient-/.test(mainWithoutSvg)) {
      findings.push('dist/index.html: decorative gradient/blur/pulse class');
    }
    if (/home-eyebrow|home-proof|home-reason__index|home-setup__number/.test(mainWithoutSvg)) {
      findings.push('dist/index.html: removed deslop UI class still present');
    }
    // Shared header still renders on `/`; check it for utility classes.
    const header = /<header\b[\s\S]*?<\/header>/i.exec(html)?.[0] || '';
    if (/\buppercase\b|backdrop-blur|animate-pulse|bg-gradient-/.test(header)) {
      findings.push('dist/index.html header: uppercase / blur / gradient / pulse class');
    }
  }

  return findings;
}

export function assertHomeDeslopClean(options) {
  const findings = auditHomeMarketingSurface(options);
  if (findings.length > 0) {
    const message = `Home marketing deslop check failed:\n${findings.map((f) => `  - ${f}`).join('\n')}`;
    const error = new Error(message);
    error.findings = findings;
    throw error;
  }
  return findings;
}
