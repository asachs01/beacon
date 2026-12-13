/**
 * Fail when a built docs HTML page has no Markdown twin, or when llms.txt
 * does not list that twin. /docs/llms.txt and /docs/llms-full.txt must be
 * the same bytes as the copies at the site root.
 *
 *   node scripts/check-docs-markdown.mjs --self-test
 *   node scripts/check-docs-markdown.mjs
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_URL, absoluteUrl } from '../docs-site/site.config.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = path.join(repoRoot, 'docs-site/dist');

const REQUIRED_MARKDOWN = [
  'index.md',
  'docs.md',
  'whats-new.md',
  'docs/getting-started/install-with-ai-assistant.md',
  'docs/reference/for-ai-agents.md',
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function decodeAttr(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function isPagefind(rel) {
  return rel.split('/').includes('pagefind');
}

function isRedirect(html) {
  return /http-equiv\s*=\s*["']refresh["']/i.test(html);
}

function isNotFoundPage(rel) {
  return rel === '404.html' || rel.endsWith('/404.html') || rel === '404/index.html';
}

/** `docs/features/calendar/index.html` → `docs/features/calendar.md`. */
export function htmlRelToMdRel(rel) {
  let page = rel.replaceAll('\\', '/');
  if (page.endsWith('/index.html')) page = page.slice(0, -'/index.html'.length);
  else if (page.endsWith('.html')) page = page.slice(0, -'.html'.length);
  else return null;
  if (page === '' || page === 'index') return 'index.md';
  return `${page}.md`;
}

function alternateMarkdownHref(html) {
  const tags = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const rel = attribute(tag, 'rel');
    const type = attribute(tag, 'type');
    if (rel?.split(/\s+/).includes('alternate') && type === 'text/markdown') {
      return attribute(tag, 'href');
    }
  }
  return null;
}

function attribute(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  if (!match) return null;
  return decodeAttr(match[1] ?? match[2]);
}

export function auditDocsOutput(entries, siteUrl) {
  const errors = [];
  const files = new Map(entries.map((entry) => [entry.path.replaceAll('\\', '/'), entry.text]));
  const htmlPages = [];

  for (const [rel, text] of files) {
    if (isPagefind(rel) || !rel.endsWith('.html')) continue;
    if (isNotFoundPage(rel) || isRedirect(text)) continue;
    htmlPages.push(rel);
    const mdRel = htmlRelToMdRel(rel);
    if (!mdRel) {
      errors.push(`${rel} has no markdown path`);
      continue;
    }
    if (!files.has(mdRel)) errors.push(`${rel} has no markdown twin ${mdRel}`);
    const expected = absoluteUrl(mdRel, siteUrl);
    const alternate = alternateMarkdownHref(text);
    if (alternate !== expected) {
      errors.push(`${rel} markdown alternate is ${JSON.stringify(alternate)}, expected ${expected}`);
    }
    const index = files.get('llms.txt') ?? '';
    if (!index.includes(expected)) errors.push(`llms.txt is missing ${expected}`);
    const full = files.get('llms-full.txt') ?? '';
    if (!full.includes(expected)) errors.push(`llms-full.txt is missing ${expected}`);
  }

  if (htmlPages.length === 0) errors.push('no HTML pages in docs output');
  if (!files.has('llms.txt')) errors.push('llms.txt missing from docs output');
  if (!files.has('llms-full.txt')) errors.push('llms-full.txt missing from docs output');
  if (files.get('docs/llms.txt') !== files.get('llms.txt')) {
    errors.push('docs/llms.txt is not the same file as llms.txt');
  }
  if (files.get('docs/llms-full.txt') !== files.get('llms-full.txt')) {
    errors.push('docs/llms-full.txt is not the same file as llms-full.txt');
  }
  for (const rel of REQUIRED_MARKDOWN) {
    if (!files.has(rel)) errors.push(`${rel} was not generated`);
    const url = absoluteUrl(rel, siteUrl);
    if (files.has('llms.txt') && !files.get('llms.txt').includes(url)) {
      errors.push(`llms.txt is missing ${url}`);
    }
  }
  return errors;
}

async function walkFiles(dir) {
  const files = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walkFiles(full)));
    else files.push(full);
  }
  return files;
}

function selfTest() {
  const site = 'https://docs.example';
  const install = absoluteUrl('docs/getting-started/install-with-ai-assistant.md', site);
  const home = absoluteUrl('index.md', site);
  const hub = absoluteUrl('docs.md', site);
  const whatsNew = absoluteUrl('whats-new.md', site);
  const agents = absoluteUrl('docs/reference/for-ai-agents.md', site);
  const page = (href) =>
    `<link rel="canonical" href="${site}/"><link rel="alternate" type="text/markdown" href="${href}">`;
  const required = [home, hub, whatsNew, install, agents];
  const index = required.map((url) => `- [Page](${url})`).join('\n');
  const full = required.map((url) => `Source: ${url}`).join('\n');
  const good = auditDocsOutput(
    [
      { path: 'index.html', text: page(home) },
      { path: 'docs/index.html', text: page(hub) },
      { path: 'whats-new/index.html', text: page(whatsNew) },
      { path: 'docs/getting-started/install-with-ai-assistant/index.html', text: page(install) },
      { path: 'docs/reference/for-ai-agents/index.html', text: page(agents) },
      { path: 'docs/features/calendar/index.html', text: page(absoluteUrl('docs/features/calendar.md', site)) },
      { path: '404.html', text: '<html>missing</html>' },
      { path: 'docs/appearance/fonts/index.html', text: '<meta http-equiv="refresh" content="0;url=/docs/customization/fonts/">' },
      { path: 'index.md', text: '# Home\n' },
      { path: 'docs.md', text: '# Docs\n' },
      { path: 'whats-new.md', text: '# News\n' },
      { path: 'docs/getting-started/install-with-ai-assistant.md', text: 'A Meta Portal guide is coming soon.\n' },
      { path: 'docs/reference/for-ai-agents.md', text: '# Agents\n' },
      { path: 'docs/features/calendar.md', text: '# Calendar\n' },
      { path: 'llms.txt', text: `${index}\n- [Calendar](${absoluteUrl('docs/features/calendar.md', site)})\n` },
      { path: 'llms-full.txt', text: `${full}\nSource: ${absoluteUrl('docs/features/calendar.md', site)}\n` },
      { path: 'docs/llms.txt', text: `${index}\n- [Calendar](${absoluteUrl('docs/features/calendar.md', site)})\n` },
      { path: 'docs/llms-full.txt', text: `${full}\nSource: ${absoluteUrl('docs/features/calendar.md', site)}\n` },
    ],
    site,
  );
  assert(good.length === 0, `expected no errors, got:\n${good.join('\n')}`);

  const missingTwin = auditDocsOutput(
    [
      { path: 'index.html', text: page(home) },
      { path: 'llms.txt', text: index },
      { path: 'llms-full.txt', text: full },
      { path: 'docs/llms.txt', text: index },
      { path: 'docs/llms-full.txt', text: full },
    ],
    site,
  );
  assert(missingTwin.some((error) => error.includes('index.md')), `expected a missing twin, got:\n${missingTwin.join('\n')}`);

  const missingIndex = auditDocsOutput(
    [
      { path: 'docs/features/calendar/index.html', text: page(absoluteUrl('docs/features/calendar.md', site)) },
      { path: 'docs/features/calendar.md', text: '# Calendar\n' },
      { path: 'index.html', text: page(home) },
      { path: 'index.md', text: '# Home\n' },
      { path: 'docs/index.html', text: page(hub) },
      { path: 'docs.md', text: '# Docs\n' },
      { path: 'whats-new/index.html', text: page(whatsNew) },
      { path: 'whats-new.md', text: '# News\n' },
      { path: 'docs/getting-started/install-with-ai-assistant/index.html', text: page(install) },
      { path: 'docs/getting-started/install-with-ai-assistant.md', text: 'soon\n' },
      { path: 'docs/reference/for-ai-agents/index.html', text: page(agents) },
      { path: 'docs/reference/for-ai-agents.md', text: '# Agents\n' },
      { path: 'llms.txt', text: index },
      { path: 'llms-full.txt', text: full },
      { path: 'docs/llms.txt', text: index },
      { path: 'docs/llms-full.txt', text: full },
    ],
    site,
  );
  assert(
    missingIndex.some((error) => error.includes('llms.txt is missing') && error.includes('calendar.md')),
    `expected llms.txt to miss calendar, got:\n${missingIndex.join('\n')}`,
  );

  assert(htmlRelToMdRel('index.html') === 'index.md', 'home twin');
  assert(htmlRelToMdRel('docs/index.html') === 'docs.md', 'hub twin');
  assert(
    htmlRelToMdRel('docs/getting-started/install-with-ai-assistant/index.html') ===
      'docs/getting-started/install-with-ai-assistant.md',
    'install page twin',
  );
  console.log('docs markdown self-test passed');
}

async function main() {
  if (process.argv.includes('--self-test')) {
    selfTest();
    return;
  }
  let paths;
  try {
    paths = await walkFiles(distRoot);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      console.error(`${path.relative(repoRoot, distRoot)} is missing. Build the docs site first.`);
      process.exit(1);
    }
    throw error;
  }
  const entries = [];
  for (const file of paths) {
    const rel = path.relative(distRoot, file).replaceAll('\\', '/');
    if (isPagefind(rel)) continue;
    if (!/\.(html|txt|md)$/.test(rel)) continue;
    entries.push({ path: rel, text: await readFile(file, 'utf8') });
  }
  const errors = auditDocsOutput(entries, SITE_URL);
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    console.error(`Docs markdown check failed (${errors.length}). SITE_URL is ${SITE_URL}.`);
    process.exit(1);
  }
  console.log(`Docs markdown check passed for ${SITE_URL}`);
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) await main();
