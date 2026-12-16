import { absoluteUrl } from '../../site.config.mjs';

const COMPONENTS = new Set([
  'Aside',
  'Badge',
  'Card',
  'FileTree',
  'Frame',
  'Icon',
  'LinkButton',
  'LinkCard',
  'Step',
  'Steps',
  'TabItem',
  'Tabs',
]);

const IMPORT_LINE = /^\s*import\s+(?:.+from\s+)?['"][^'"]+['"]\s*;?\s*$/;
const EXPORT_LINE = /^\s*export\s+(?:default\s+)?(?:const|let|var|function|class|async)\b/;

/**
 * Clean Markdown for one content file: title/description frontmatter, Starlight-style
 * callouts as blockquotes, MDX components flattened, and site links made absolute.
 * Code fences are left alone, including `<token>` and example URLs inside them.
 */
export function toAgentMarkdown(source, siteUrl) {
  const { data, body } = splitFrontmatter(source);
  return formatAgentPage({
    title: data.title,
    description: data.description,
    body,
    siteUrl,
    clean: true,
  });
}

export function formatAgentPage({ title, description, body, siteUrl, clean = true }) {
  let text = String(body ?? '');
  if (clean) {
    text = stripMdxNoise(text);
    text = transformComponents(text);
    text = absolutizeMarkdown(text, siteUrl);
    text = transformCallouts(text);
  } else {
    text = absolutizeMarkdown(text, siteUrl);
  }
  return withFrontmatter({ title, description }, collapse(text));
}

export function splitFrontmatter(source) {
  const normalized = String(source).replace(/^\uFEFF/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(normalized);
  if (!match) return { data: {}, body: normalized };
  return { data: parseFrontmatter(match[1]), body: normalized.slice(match[0].length) };
}

function parseFrontmatter(block) {
  const data = {};
  for (const line of block.split('\n')) {
    if (!line || /^\s/.test(line)) continue;
    const match = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
    if (!match) continue;
    const raw = match[2].trim();
    if (!raw || raw === '|' || raw === '>' || raw === '|-' || raw === '>-') continue;
    data[match[1]] = parseScalar(raw);
  }
  return data;
}

function parseScalar(value) {
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  return value;
}

function withFrontmatter(data, body) {
  const lines = [];
  if (data.title != null && String(data.title).trim()) lines.push(`title: ${JSON.stringify(String(data.title))}`);
  if (data.description != null && String(data.description).trim()) {
    lines.push(`description: ${JSON.stringify(String(data.description))}`);
  }
  const prose = body.startsWith('\n') ? body.replace(/^\n+/, '') : body;
  if (!lines.length) return prose;
  return `---\n${lines.join('\n')}\n---\n\n${prose}`;
}

function collapse(text) {
  return `${text.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '')}\n`;
}

function stripMdxNoise(text) {
  return mapOutsideFences(text, (chunk) => {
    const withoutComments = chunk.replace(/<!--[\s\S]*?-->/g, '');
    return withoutComments
      .split('\n')
      .filter((line) => !IMPORT_LINE.test(line) && !EXPORT_LINE.test(line))
      .join('\n');
  });
}

export function absolutizeMarkdown(text, siteUrl) {
  return mapOutsideFences(text, (chunk) => mapOutsideInlineCode(chunk, (plain) => replaceLinks(plain, siteUrl)));
}

function replaceLinks(text, siteUrl) {
  let out = text.replace(
    /(!?\[[^\]]*\])\((\/(?!\/)[^)\s]*)(\s+(?:"[^"]*"|'[^']*'))?\)/g,
    (_all, label, href, title = '') => `${label}(${toAbsolute(href, siteUrl)}${title})`,
  );
  out = out.replace(
    /^(\[[^\]]+\]:\s+)(\/(?!\/)\S*)(.*)$/gm,
    (_all, prefix, href, rest) => `${prefix}${toAbsolute(href, siteUrl)}${rest}`,
  );
  out = out.replace(
    /\b(href|src)=("|\')(\/(?!\/)[^"']*)\2/g,
    (_all, attr, quote, href) => `${attr}=${quote}${toAbsolute(href, siteUrl)}${quote}`,
  );
  return out;
}

function toAbsolute(href, siteUrl) {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  return absoluteUrl(href, siteUrl);
}

function mapOutsideInlineCode(text, fn) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '`') {
      const next = text.indexOf('`', i);
      const end = next === -1 ? text.length : next;
      out += fn(text.slice(i, end));
      i = end;
      continue;
    }
    let len = 1;
    while (text[i + len] === '`') len += 1;
    const closer = text.indexOf('`'.repeat(len), i + len);
    if (closer === -1) {
      out += fn(text.slice(i));
      break;
    }
    out += text.slice(i, closer + len);
    i = closer + len;
  }
  return out;
}

/**
 * Split fenced code from prose. A leading blockquote marker (`> `) does not hide a fence,
 * so link rewriting still skips code that a callout has already quoted.
 */
function mapOutsideFences(text, fn) {
  const lines = text.split('\n');
  const chunks = [];
  let fence = null;
  let buf = [];
  const flush = (isFence) => {
    if (buf.length === 0) return;
    const chunk = buf.join('\n');
    chunks.push(isFence ? chunk : fn(chunk));
    buf = [];
  };
  for (const line of lines) {
    const logical = line.replace(/^(?:>[ \t]?)+/, '');
    if (!fence) {
      const opened = fenceOpen(logical);
      if (opened) {
        flush(false);
        fence = opened;
        buf.push(line);
        continue;
      }
      buf.push(line);
      continue;
    }
    buf.push(line);
    if (fenceClose(logical, fence)) {
      flush(true);
      fence = null;
    }
  }
  flush(Boolean(fence));
  return chunks.join('\n');
}

function fenceOpen(line) {
  const match = /^(\s{0,3})(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return null;
  return { char: match[2][0], len: match[2].length };
}

function fenceClose(line, fence) {
  const match = new RegExp(`^\\s{0,3}(\\${fence.char}{${fence.len},})\\s*$`).exec(line);
  return Boolean(match);
}

function transformCallouts(text) {
  const lines = text.split('\n');
  const out = [];
  let fence = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (fence) {
      out.push(line);
      if (fenceClose(line, fence)) fence = null;
      continue;
    }
    const opened = fenceOpen(line);
    if (opened) {
      fence = opened;
      out.push(line);
      continue;
    }
    const callout = /^(\s*):::([A-Za-z][\w-]*)(?:\[([^\]]*)\])?\s*$/.exec(line);
    if (!callout) {
      out.push(line);
      continue;
    }
    const title = (callout[3] && callout[3].trim()) || titleCase(callout[2]);
    const body = [];
    let closed = false;
    let innerFence = null;
    for (i += 1; i < lines.length; i += 1) {
      const inner = lines[i];
      if (!innerFence && /^\s*:::\s*$/.test(inner)) {
        closed = true;
        break;
      }
      if (innerFence) {
        if (fenceClose(inner, innerFence)) innerFence = null;
      } else {
        const innerOpen = fenceOpen(inner);
        if (innerOpen) innerFence = innerOpen;
      }
      body.push(inner);
    }
    if (!closed) {
      out.push(line, ...body);
      break;
    }
    out.push(blockquote(title, body.join('\n')));
  }
  return out.join('\n');
}

function blockquote(title, body) {
  const trimmed = String(body).replace(/^\n+/, '').replace(/\n+$/, '');
  const lines = [`> **${title}**`];
  if (trimmed) {
    lines.push('>');
    for (const line of trimmed.split('\n')) lines.push(line.length ? `> ${line}` : '>');
  }
  return lines.join('\n');
}

function titleCase(kind) {
  const known = { caution: 'Caution', note: 'Note', tip: 'Tip', warning: 'Warning', danger: 'Danger' };
  if (known[kind.toLowerCase()]) return known[kind.toLowerCase()];
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

function transformComponents(text) {
  let out = '';
  let i = 0;
  let fence = null;
  while (i < text.length) {
    if (isLineStart(text, i)) {
      const lineEnd = text.indexOf('\n', i);
      const end = lineEnd === -1 ? text.length : lineEnd + 1;
      const line = text.slice(i, lineEnd === -1 ? text.length : lineEnd);
      if (!fence) {
        const opened = fenceOpen(line);
        if (opened) {
          out += text.slice(i, end);
          i = end;
          fence = opened;
          continue;
        }
      } else if (fenceClose(line, fence)) {
        out += text.slice(i, end);
        i = end;
        fence = null;
        continue;
      }
    }
    if (fence) {
      out += text[i];
      i += 1;
      continue;
    }
    if (text[i] === '<') {
      const tag = parseOpenTag(text, i);
      if (tag && COMPONENTS.has(tag.name)) {
        if (tag.selfClosing) {
          out += degrade(tag, '');
          i = tag.end;
          continue;
        }
        const close = findClosing(text, tag.end, tag.name);
        if (close) {
          const inner = transformComponents(text.slice(tag.end, close.start));
          const content = tag.name === 'Aside' ? transformCallouts(inner) : inner;
          out += degrade(tag, content);
          i = close.end;
          continue;
        }
      }
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function isLineStart(text, index) {
  return index === 0 || text[index - 1] === '\n';
}

function degrade(tag, inner) {
  const title = attr(tag, 'title') || attr(tag, 'label');
  const href = attr(tag, 'href');
  const description = attr(tag, 'description');
  const body = inner.trim();
  switch (tag.name) {
    case 'Aside':
      return `${blockquote(title || titleCase(attr(tag, 'type') || 'note'), body)}\n\n`;
    case 'Tabs':
    case 'Steps':
    case 'Frame':
      return body ? `${body}\n\n` : '';
    case 'TabItem':
    case 'Step':
      return `${title ? `### ${title}\n\n` : ''}${body}\n\n`;
    case 'Card':
      return `${title ? `### ${title}\n\n` : ''}${description ? `${description}\n\n` : ''}${body}\n\n`;
    case 'LinkCard':
    case 'LinkButton': {
      const label = title || href || 'Link';
      const link = href ? `[${label}](${href})` : label;
      return description ? `- ${link}: ${description}\n\n` : `- ${link}\n\n`;
    }
    case 'FileTree':
      return `\`\`\`\n${body}\n\`\`\`\n\n`;
    case 'Badge':
      return title || body;
    case 'Icon':
      return '';
    default:
      return body ? `${body}\n\n` : '';
  }
}

function attr(tag, name) {
  const value = tag.attrs[name];
  return value == null ? '' : String(value).trim();
}

function parseOpenTag(text, index) {
  const match = /^<([A-Z][A-Za-z0-9]*)\b/.exec(text.slice(index));
  if (!match) return null;
  const name = match[1];
  let j = index + match[0].length;
  let quote = null;
  while (j < text.length) {
    const char = text[j];
    if (quote) {
      if (char === '\\' && quote === '"') {
        j += 2;
        continue;
      }
      if (char === quote) quote = null;
      j += 1;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      j += 1;
      continue;
    }
    if (char === '>') {
      const selfClosing = text[j - 1] === '/';
      const raw = text.slice(index + match[0].length, selfClosing ? j - 1 : j);
      return { name, attrs: parseAttrs(raw), selfClosing, end: j + 1 };
    }
    j += 1;
  }
  return null;
}

function parseAttrs(raw) {
  const attrs = {};
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})/g;
  let match = re.exec(raw);
  while (match) {
    attrs[match[1]] = (match[2] ?? match[3] ?? match[4] ?? '').trim();
    match = re.exec(raw);
  }
  return attrs;
}

function findClosing(text, from, name) {
  let i = from;
  let depth = 1;
  let fence = null;
  const closeRe = new RegExp(`^</${name}\\s*>`);
  while (i < text.length) {
    if (isLineStart(text, i)) {
      const lineEnd = text.indexOf('\n', i);
      const line = text.slice(i, lineEnd === -1 ? text.length : lineEnd);
      const next = lineEnd === -1 ? text.length : lineEnd + 1;
      if (!fence) {
        const opened = fenceOpen(line);
        if (opened) {
          fence = opened;
          i = next;
          continue;
        }
      } else if (fenceClose(line, fence)) {
        fence = null;
        i = next;
        continue;
      }
    }
    if (fence) {
      i += 1;
      continue;
    }
    if (text[i] === '<') {
      const open = parseOpenTag(text, i);
      if (open && open.name === name) {
        if (!open.selfClosing) depth += 1;
        i = open.end;
        continue;
      }
      const close = closeRe.exec(text.slice(i));
      if (close) {
        depth -= 1;
        const end = i + close[0].length;
        if (depth === 0) return { start: i, end };
        i = end;
        continue;
      }
    }
    i += 1;
  }
  return null;
}
