/**
 * Marketing front-page deslop checks for the docs-site `/` page.
 * Audits source copy/CSS and, when present, built dist/index.html.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const docsSiteRoot = path.resolve(here, '../..');

const BANNED_MARKETING_WORDS = /\b(secure|private|encrypted)\b/i;
/** Zero-padded step labels like "01" / "02" as whole tokens (not asachs01). */
const ZERO_PADDED_STEP = /\b0[1-9]\b/;
const MIDDLE_DOT_SEP = /\S\s*·\s*\S/;
const PIPE_WORD_SEP = /[A-Za-z0-9]\s+\|\s+[A-Za-z0-9]/;
const BARE_SKYLIGHT = /\bSkylight\b(?!\s+Calendar)/;
const SPARKLE = /(?:sparkle|✨|✦|✧)/i;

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
  // Decorative page gradients (hero/CTA), not solid device chrome fills.
  if (/radial-gradient\s*\(/i.test(css)) {
    findings.push(`${label}: radial-gradient`);
  }
  if (/linear-gradient\s*\(/i.test(css) && /home-hero|home-cta|home-bento|home-glow/i.test(css)) {
    findings.push(`${label}: decorative linear-gradient`);
  }
  if (/backdrop-blur|filter:\s*blur\(/i.test(css)) {
    findings.push(`${label}: decorative blur`);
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
    // Scan the marketing main only — skip <title> "Page | Site" and chrome chrome.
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
    // Shared header/footer still render on `/`; check those fragments too for utility classes.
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
