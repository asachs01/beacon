/**
 * Deslop checks for the docs pages: docs layout, sidebar, mobile docs menu,
 * the /docs/ hub, What's New, the 404 page, and docs content.
 *
 * This complements the front-page deslop check (home-deslop) and does not
 * scan the front page, its components, or the shared header and footer.
 *
 * Rules are narrow on purpose, because this runs in the docs test step:
 * - Bare "Skylight" is only looked for in prose. URLs, link targets, code,
 *   and the name of the built-in "Skylight" theme are left alone.
 * - Step numbering only counts when a zero-padded number starts a heading
 *   or list item, so version strings such as 1.05 are not flagged.
 * - Gradients are not checked here.
 *
 *   node --test src/lib/docs-pages-deslop.test.mjs
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const docsSiteRoot = path.resolve(here, '../..');

/** Remove fenced code, inline code, HTML comments, and link/image targets. */
export function stripMarkdownNonProse(md) {
  return md
    .replace(/^---\n[\s\S]*?\n---\n/, (fm) => fm.replace(/^(description|title):.*$/gm, (line) => line))
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\]\([^)\s]*(?:\s+"[^"]*")?\)/g, '] ')
    .replace(/<(?:https?:)?[^>\s]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ');
}

/** Visible text of an HTML fragment, without scripts, styles, code, svg, or attributes. */
export function visibleHtmlText(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<pre\b[\s\S]*?<\/pre>/gi, ' ')
    .replace(/<code\b[\s\S]*?<\/code>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The built-in light theme is named "Skylight" in the app, so naming the theme is fine.
const THEME_NAME_AFTER = /^\s*(?:theme\b|\(default light|\(light\)|\(day\))/i;
const THEME_NAME_BEFORE = /(?:"|“|\*\*)$/;

export function findBareSkylight(prose) {
  const hits = [];
  const re = /\bSkylight\b(?!\s+Calendar\b)/g;
  let m;
  while ((m = re.exec(prose))) {
    const after = prose.slice(m.index + m[0].length, m.index + m[0].length + 20);
    const before = prose.slice(Math.max(0, m.index - 2), m.index);
    if (THEME_NAME_AFTER.test(after) || THEME_NAME_BEFORE.test(before)) continue;
    hits.push(prose.slice(Math.max(0, m.index - 40), m.index + 50).replace(/\s+/g, ' ').trim());
  }
  return hits;
}

const BANNED_WORD = /\bvulnerabilit(?:y|ies)\b/i;
const SPARKLE = /✨|\bsparkles\b/i;
const MIDDLE_DOT = /\S\s·\s\S/;
// Zero-padded numbering only at the start of a heading, list item, or table-free line label.
const ZERO_PADDED_LABEL = /^\s*(?:#{1,6}\s+|(?:[-*+]|\d+\.)\s+)?(?:\*\*)?0\d(?:\*\*)?[.):]?\s+\S/;

export function findProseViolations(prose, label, { markdown = false } = {}) {
  const findings = [];
  for (const hit of findBareSkylight(prose)) findings.push(`${label}: bare "Skylight" (write "Skylight Calendar"): …${hit}…`);
  if (BANNED_WORD.test(prose)) findings.push(`${label}: uses the word "vulnerability"`);
  if (SPARKLE.test(prose)) findings.push(`${label}: sparkle decoration`);
  if (MIDDLE_DOT.test(prose)) findings.push(`${label}: middle-dot separator (·)`);
  if (markdown) {
    for (const line of prose.split('\n')) {
      if (/^\s*\|/.test(line)) continue;
      if (ZERO_PADDED_LABEL.test(line) && /^\s*(?:#{1,6}\s+|(?:[-*+]|\d+\.)\s+)(?:\*\*)?0\d/.test(line)) {
        findings.push(`${label}: zero-padded numbering: ${line.trim().slice(0, 60)}`);
      }
    }
  }
  return findings;
}

/** Pipe characters that join alternatives in prose, outside tables and code. */
/**
 * Em dashes in docs prose, and in frontmatter title and description.
 * Code fences, inline code, and URLs are removed first, so an em dash in a
 * code sample is not flagged. Other frontmatter fields are not checked.
 */
export function findEmDashes(markdown, label) {
  const findings = [];
  const frontmatter = markdown.match(/^---\n([\s\S]*?)\n---\n/);
  if (frontmatter) {
    frontmatter[1].split('\n').forEach((line, i) => {
      if (/^(title|description):/.test(line) && line.includes('\u2014')) {
        findings.push(`${label}:${i + 2}: em dash in frontmatter ${line.split(':')[0]}: ${line.trim().slice(0, 90)}`);
      }
    });
  }
  const withoutFrontmatter = markdown.replace(/^---\n[\s\S]*?\n---\n/, (fm) => fm.replace(/[^\n]/g, ' '));
  const prose = stripMarkdownNonProse(withoutFrontmatter);
  prose.split('\n').forEach((line, i) => {
    if (line.includes('\u2014')) {
      findings.push(`${label}:${i + 1}: em dash in docs prose: ${line.trim().slice(0, 90)}`);
    }
  });
  return findings;
}

export function findPipeSeparators(markdown, label) {
  const findings = [];
  for (const line of stripMarkdownNonProse(markdown).split('\n')) {
    if (/^\s*\|/.test(line) || /^\s*[-:| ]+$/.test(line)) continue;
    if (/\s\|\s/.test(line)) findings.push(`${label}: pipe separator (|): ${line.trim().slice(0, 80)}`);
  }
  return findings;
}

function cssDeclarations(body) {
  return body
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const i = part.indexOf(':');
      if (i < 0) return null;
      return { prop: part.slice(0, i).trim().toLowerCase(), value: part.slice(i + 1).trim() };
    })
    .filter(Boolean);
}

function isZeroBorderWidth(token) {
  return /^(?:0(?:\.0+)?(?:px|em|rem|%)?|none)$/i.test(token);
}

function borderWidthIsAccent(value) {
  const token = value.trim().split(/\s+/)[0] || '';
  if (!token || /^(?:solid|dashed|dotted|double|groove|ridge|inset|outset|hidden)$/i.test(token)) return false;
  return !isZeroBorderWidth(token);
}

function insetShadowIsLeftAccent(value) {
  if (!/\binset\b/i.test(value)) return false;
  const lengths = [...value.matchAll(/(-?\d*\.?\d+)(px|em|rem)?/gi)].map((m) => Number(m[1]));
  return lengths.some((n) => n !== 0);
}

/** True when a callout rule paints a left or inline-start accent. */
export function calloutRuleHasLeftAccent(body) {
  const decls = cssDeclarations(body);
  const widthOf = (side) => {
    const shorthand = decls.find((d) => d.prop === `border-${side}`);
    const width = decls.find((d) => d.prop === `border-${side}-width`);
    if (width) return borderWidthIsAccent(width.value);
    if (shorthand) return borderWidthIsAccent(shorthand.value);
    return null;
  };
  for (const side of ['left', 'inline-start']) {
    const accentWidth = widthOf(side);
    if (accentWidth) return true;
    const colored = decls.some((d) => d.prop === `border-${side}-color` || d.prop === `border-${side}-style`);
    if (colored && accentWidth !== false) return true;
    if (decls.some((d) => d.prop.startsWith(`border-${side}-`) && d.prop !== `border-${side}-width` && d.prop !== `border-${side}-color` && d.prop !== `border-${side}-style`)) {
      if (accentWidth !== false) return true;
    }
  }
  return decls.some((d) => d.prop === 'box-shadow' && insetShadowIsLeftAccent(d.value));
}

export function auditCalloutBorders(root = docsSiteRoot) {
  const findings = [];
  const read = (p) => readFileSync(path.join(root, p), 'utf8');
  const globalCss = read('src/styles/global.css');
  for (const selector of ['.prose blockquote', '.docs-caution', '.docs-note']) {
    const body = cssRuleBody(globalCss, selector);
    if (calloutRuleHasLeftAccent(body)) {
      findings.push(`global.css: ${selector} uses a colored left-border accent`);
    }
  }
  return findings;
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function rel(root, p) {
  return path.relative(root, p).split(path.sep).join('/');
}

function cssRuleBody(css, selector) {
  const re = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'g');
  return [...css.matchAll(re)].map((m) => m[1]).join('\n');
}

export function auditDocsChromeSource(root = docsSiteRoot) {
  const findings = [];
  const read = (p) => readFileSync(path.join(root, p), 'utf8');

  const sidebar = read('src/components/Sidebar.astro');
  if (/text-transform:\s*uppercase/i.test(sidebar) || /\buppercase\b/.test(sidebar.replace(/<style[\s\S]*?<\/style>/, ''))) {
    findings.push('Sidebar.astro: all-caps section labels');
  }
  if (!/sidebar-whats-new/.test(sidebar) || !/#mobile-sidebar-content\)\s*\.sidebar-whats-new\s*\{[^}]*display:\s*none/.test(sidebar)) {
    findings.push('Sidebar.astro: mobile menu would list What\'s New twice');
  }

  const layout = read('src/layouts/DocsLayout.astro');
  const editIdx = layout.indexOf('Edit this page on GitHub');
  const slotIdx = layout.indexOf('<slot />');
  if (editIdx !== -1 && slotIdx !== -1 && editIdx < slotIdx) {
    findings.push('DocsLayout.astro: "Edit this page on GitHub" sits above the page content');
  }

  const hub = read('src/pages/docs/index.astro');
  if (/<>\s*—/.test(hub) || /\]\s*—\s*\{item\.description/.test(hub)) {
    findings.push('docs/index.astro: em-dash separator between link and description');
  }

  const notFound = read('src/pages/404.astro');
  if (/\buppercase\b/.test(notFound)) findings.push('404.astro: all-caps eyebrow label');

  const welcome = read('src/content/docs/getting-started/welcome.mdx');
  if (/^title:.*daily signal/m.test(welcome)) findings.push('welcome.mdx: slogan used as the sidebar and page title');

  return findings;
}

export function auditDocsContentSource(root = docsSiteRoot) {
  const findings = [];
  const dir = path.join(root, 'src/content/docs');
  for (const file of walk(dir)) {
    if (!/\.mdx?$/.test(file)) continue;
    const label = rel(root, file);
    const md = readFileSync(file, 'utf8');
    findings.push(...findProseViolations(stripMarkdownNonProse(md), label, { markdown: true }));
    findings.push(...findPipeSeparators(md, label));
    findings.push(...findEmDashes(md, label));
  }
  return findings;
}

function isDocsHtml(r) {
  if (r === '404.html' || r === 'whats-new/index.html' || r === 'docs/index.html') return true;
  return r.startsWith('docs/') && r.endsWith('.html');
}

export function auditBuiltChrome(root = docsSiteRoot) {
  return auditBuilt(root, 'chrome');
}

export function auditBuiltDocsText(root = docsSiteRoot) {
  return auditBuilt(root, 'text');
}

function auditBuilt(root, part) {
  const findings = [];
  const dist = path.join(root, 'dist');
  if (!existsSync(dist)) {
    // `npm test` runs before the build in CI, so dist/ may not exist yet.
    // Say so loudly instead of skipping without a trace.
    console.warn('[docs-pages-deslop] dist/ not found: built-page checks skipped. Run `npm run build` and rerun the tests to include them.');
    return findings;
  }
  for (const file of walk(dist)) {
    const r = rel(dist, file);
    if (!isDocsHtml(r) || r.split('/').includes('pagefind')) continue;
    const html = readFileSync(file, 'utf8');
    const main = /<main\b[\s\S]*?<\/main>/i.exec(html)?.[0] ?? '';
    if (part === 'text') findings.push(...findProseViolations(visibleHtmlText(main), `dist/${r}`));
    if (part !== 'chrome') continue;
    const sidebar = /<aside\b[\s\S]*?<\/aside>/i.exec(html)?.[0] ?? '';
    if (/daily signal/i.test(visibleHtmlText(sidebar))) findings.push(`dist/${r}: slogan in the docs sidebar`);
    if (r === 'whats-new/index.html') {
      for (const section of html.match(/<section>[\s\S]*?<\/section>/g) ?? []) {
        const version = /<h2 id="v([^"]+)"/.exec(section)?.[1];
        if (version && new RegExp(`<h1[^>]*>(?:<a[^>]*>)?\\s*${version.replace(/\./g, '\\.')}\\b`).test(section)) {
          findings.push(`dist/${r}: release ${version} heading repeated inside its notes`);
        }
      }
    }
  }
  return findings;
}

/**
 * scopes: which rule groups to run. Later docs deslop PRs add their group
 * here once the matching cleanup has landed.
 */
export const DOCS_DESLOP_SCOPES = ['chrome', 'content', 'callouts'];

export function auditDocsPagesDeslop(root = docsSiteRoot, scopes = DOCS_DESLOP_SCOPES) {
  const findings = [];
  if (scopes.includes('chrome')) findings.push(...auditDocsChromeSource(root), ...auditBuiltChrome(root));
  if (scopes.includes('content')) findings.push(...auditDocsContentSource(root), ...auditBuiltDocsText(root));
  if (scopes.includes('callouts')) findings.push(...auditCalloutBorders(root));
  return findings;
}
