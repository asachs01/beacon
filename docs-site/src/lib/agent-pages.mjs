import { stripLeadingReleaseHeadingMarkdown } from './whats-new-heading.mjs';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_URL, absoluteUrl, applySiteUrl } from '../../site.config.mjs';
import { homePage } from '../data/home-page.mjs';
import { formatAgentPage, splitFrontmatter, toAgentMarkdown } from './agent-markdown.mjs';
import { docsHub } from './docs-hub.mjs';
import { formatReleaseDate, loadWhatsNew } from './releases.mjs';
import { SECTION_CONFIG } from './section-config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function collectAgentPages(options = {}) {
  const siteUrl = options.siteUrl || SITE_URL;
  const contentDir = options.contentDir || findContentDir();
  const whatsNew = options.whatsNew || (await loadWhatsNew());
  const docs = readDocPages(contentDir, siteUrl);
  return [homeAgentPage(siteUrl), hubAgentPage(docs, siteUrl), whatsNewAgentPage(whatsNew, siteUrl), ...docs];
}

export function buildLlmsTxt(pages, siteUrl = SITE_URL) {
  const preamble = applySiteUrl(readTemplate('preamble.txt'), siteUrl).trim();
  const footer = applySiteUrl(readTemplate('footer.txt'), siteUrl).trim();
  return `${preamble}\n\n${renderIndex(pages, siteUrl).trim()}\n\n${footer}\n`;
}

export function buildLlmsFull(pages, siteUrl = SITE_URL) {
  const preamble = applySiteUrl(readTemplate('preamble.txt'), siteUrl).trim();
  const parts = pages.map((page) => {
    const url = absoluteUrl(page.mdPath, siteUrl);
    return `Source: ${url}\n\n${page.markdown.trim()}\n`;
  });
  return `${preamble}\n\n${parts.join('\n---\n\n')}`;
}

function renderIndex(pages, siteUrl) {
  const groups = new Map();
  for (const page of pages) {
    if (!groups.has(page.group)) groups.set(page.group, []);
    groups.get(page.group).push(page);
  }
  const ordered = [...groups.entries()].sort((a, b) => a[1][0].groupOrder - b[1][0].groupOrder);
  const sections = [];
  for (const [label, items] of ordered) {
    const lines = [`## ${label}`, ''];
    const blurb = items.find((item) => item.sectionBlurb)?.sectionBlurb;
    if (blurb) lines.push(blurb, '');
    for (const page of items) {
      const url = absoluteUrl(page.mdPath, siteUrl);
      const description = oneLine(page.description);
      const suffix = description ? `: ${description}` : '';
      lines.push(`- [${escapeLinkText(page.title)}](${url})${suffix}`);
    }
    sections.push(lines.join('\n'));
  }
  return `${sections.join('\n\n')}\n`;
}

function homeAgentPage(siteUrl) {
  const page = homePage;
  const lines = [
    `# ${page.h1}`,
    '',
    page.lede,
    '',
    `[${page.primaryLabel}](${page.primaryHref})`,
    '',
    `[${page.secondaryLabel}](${page.secondaryHref})`,
    '',
    '## Product screenshots',
    '',
  ];
  for (const tab of page.showcase.tabs) {
    lines.push(`- ${tab.label}: ${tab.src}`);
  }
  lines.push('', `## ${page.reasonsHeading}`, '');
  for (const reason of page.reasons) {
    lines.push(`### ${reason.title}`, '', reason.description, '');
  }
  lines.push(`## ${page.capabilitiesHeading}`, '');
  for (const capability of page.capabilities) {
    lines.push(`### ${capability.title}`, '', capability.description, '');
  }
  lines.push(`## ${page.setupHeading}`, '');
  for (const step of page.setupSteps) {
    lines.push(`${step.step}. **${step.title}** — ${step.description}`);
  }
  lines.push('', `## ${page.docsHeading}`, '');
  for (const link of page.docLinks) {
    lines.push(`- [${link.title}](${link.href}): ${link.description}`);
  }
  lines.push('', `## ${page.ctaTitle}`, '', page.ctaBody, '', `[${page.primaryLabel}](${page.primaryHref})`, '');
  lines.push(`[${page.ctaSecondaryLabel}](${page.ctaSecondaryHref})`, '');
  return {
    title: page.title,
    description: page.description,
    order: 0,
    group: 'Start here',
    groupOrder: 0,
    sectionBlurb: '',
    mdPath: '/index.md',
    htmlPath: '/',
    markdown: formatAgentPage({
      title: page.title,
      description: page.description,
      body: lines.join('\n'),
      siteUrl,
    }),
  };
}

function hubAgentPage(docs, siteUrl) {
  const lines = [
    `# ${docsHub.title}`,
    '',
    `${docsHub.before}[${docsHub.welcomeLabel}](${docsHub.welcomeHref})${docsHub.mid}[${docsHub.installLabel}](${docsHub.installHref})${docsHub.after}`,
    '',
  ];
  const groups = new Map();
  for (const doc of docs) {
    if (!groups.has(doc.group)) groups.set(doc.group, []);
    groups.get(doc.group).push(doc);
  }
  const ordered = [...groups.values()].sort((a, b) => a[0].groupOrder - b[0].groupOrder);
  for (const items of ordered) {
    lines.push(`## ${items[0].group}`, '');
    if (items[0].sectionBlurb) lines.push(items[0].sectionBlurb, '');
    for (const item of items) {
      const description = oneLine(item.description);
      const suffix = description ? ` — ${description}` : '';
      lines.push(`- [${item.title}](${item.htmlPath})${suffix}`);
    }
    lines.push('');
  }
  return {
    title: docsHub.title,
    description: docsHub.description,
    order: 1,
    group: 'Start here',
    groupOrder: 0,
    sectionBlurb: '',
    mdPath: '/docs.md',
    htmlPath: '/docs/',
    markdown: formatAgentPage({
      title: docsHub.title,
      description: docsHub.description,
      body: lines.join('\n'),
      siteUrl,
    }),
  };
}

function whatsNewAgentPage(whatsNew, siteUrl) {
  const title = "What's New";
  const description = 'The latest Beacon releases, with the date, version, and notes.';
  const intro =
    whatsNew?.source === 'github'
      ? 'The latest releases from GitHub, newest first.'
      : 'GitHub releases were unavailable for this build, so these notes come from CHANGELOG.md.';
  const lines = [`# ${title}`, '', intro, ''];
  const releases = Array.isArray(whatsNew?.releases) ? whatsNew.releases.slice(0, 20) : [];
  if (releases.length === 0) lines.push('No releases to show yet.', '');
  for (const release of releases) {
    lines.push(`## ${release.version}`, '');
    if (release.date) lines.push(formatReleaseDate(release.date), '');
    // Notes start with their own "1.80.0 (2026-12-28)" heading; the version and
    // date are already printed above, so drop that repeated heading.
    const notes = stripLeadingReleaseHeadingMarkdown(release.notes || '').trim();
    lines.push(notes || '_No notes for this release._', '');
  }
  return {
    title,
    description,
    order: 2,
    group: 'Start here',
    groupOrder: 0,
    sectionBlurb: '',
    mdPath: '/whats-new.md',
    htmlPath: '/whats-new/',
    markdown: formatAgentPage({
      title,
      description,
      body: lines.join('\n'),
      siteUrl,
      clean: false,
    }),
  };
}

function readDocPages(contentDir, siteUrl) {
  return walkMarkdown(contentDir)
    .map((file) => {
      const id = path.relative(contentDir, file).replaceAll('\\', '/').replace(/\.mdx?$/, '');
      const source = readFileSync(file, 'utf8');
      const { data } = splitFrontmatter(source);
      const sectionKey = id.includes('/') ? id.split('/')[0] : 'general';
      const section = SECTION_CONFIG[sectionKey];
      return {
        id,
        title: data.title != null ? String(data.title) : id,
        description: data.description != null ? String(data.description) : '',
        order: typeof data.order === 'number' ? data.order : 0,
        group: section?.label ?? 'Docs',
        groupOrder: section?.order ?? 99,
        sectionBlurb: section?.blurb ?? '',
        mdPath: `/docs/${id}.md`,
        htmlPath: `/docs/${id}/`,
        markdown: toAgentMarkdown(source, siteUrl),
      };
    })
    .sort((a, b) => a.groupOrder - b.groupOrder || a.order - b.order || a.id.localeCompare(b.id));
}

function walkMarkdown(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkMarkdown(full));
    else if (/\.mdx?$/.test(entry.name)) files.push(full);
  }
  return files;
}

function findContentDir() {
  const candidates = [
    path.resolve(process.cwd(), 'src/content/docs'),
    path.resolve(process.cwd(), 'docs-site/src/content/docs'),
    path.resolve(here, '../content/docs'),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`Docs content directory not found. Looked in: ${candidates.join(', ')}`);
  return found;
}

function readTemplate(name) {
  const candidates = [
    path.resolve(process.cwd(), 'llms', name),
    path.resolve(process.cwd(), 'docs-site/llms', name),
    path.resolve(here, '../../llms', name),
  ];
  const file = candidates.find((candidate) => existsSync(candidate));
  if (!file) throw new Error(`Missing ${name}. Looked in: ${candidates.join(', ')}`);
  return readFileSync(file, 'utf8');
}

function oneLine(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function escapeLinkText(value) {
  return String(value).replace(/[\[\]]/g, '\\$&');
}
