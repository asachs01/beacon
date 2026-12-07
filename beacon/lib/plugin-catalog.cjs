/**
 * Read the Claude Code plugin (skills and slash commands) for the MCP server.
 *
 * claude-plugin/ is the only copy of that markdown. This module scans it on
 * each call, so a skill directory added later shows up with no code change.
 * Client-supplied names and URIs are never joined onto a filesystem path.
 * A read resolves only a name that this scan just enumerated.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const SKILL_URI_PREFIX = 'beacon://skills/';
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

class CatalogError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CatalogError';
  }
}

function isSafeName(name) {
  return typeof name === 'string' && SAFE_NAME.test(name) && !name.includes('..');
}

function resolvePluginRoot(serverDir, envValue) {
  if (typeof envValue === 'string' && envValue.trim()) {
    return path.resolve(envValue.trim());
  }
  return path.join(serverDir, 'claude-plugin');
}

/** Real file path, or null when it is missing or escapes parentDir. */
function containedFile(parentDir, candidatePath) {
  let parentReal;
  try {
    parentReal = fs.realpathSync(parentDir);
  } catch {
    return null;
  }
  let fileReal;
  try {
    fileReal = fs.realpathSync(candidatePath);
  } catch {
    return null;
  }
  const rel = path.relative(parentReal, fileReal);
  if (rel === '' || path.isAbsolute(rel)) return null;
  const parts = rel.split(path.sep);
  if (parts.some((part) => part === '..' || part === '')) return null;
  try {
    if (!fs.statSync(fileReal).isFile()) return null;
  } catch {
    return null;
  }
  return fileReal;
}

function unquoteScalar(value) {
  const trimmed = String(value).trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null' || trimmed === '~') return null;
  return trimmed;
}

function foldLines(lines) {
  let out = '';
  for (const line of lines) {
    if (line === '') {
      out = out.replace(/[ \n]+$/, '');
      out += '\n';
      continue;
    }
    if (out && !out.endsWith('\n')) out += ' ';
    out += line;
  }
  return out.trim();
}

function parseBlockScalar(lines, start) {
  const parts = [];
  let i = start;
  let contentIndent = null;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      parts.push('');
      i += 1;
      continue;
    }
    const indent = line.match(/^(\s*)/)[1].length;
    if (contentIndent === null) contentIndent = indent;
    if (indent < contentIndent) break;
    parts.push(line.slice(contentIndent));
    i += 1;
  }
  while (parts.length && parts[parts.length - 1] === '') parts.pop();
  return { value: foldLines(parts), next: i };
}

function parseYamlList(lines, start) {
  const items = [];
  let i = start;
  let listIndent = null;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const itemMatch = /^(\s*)-\s(.*)$/.exec(line);
    if (!itemMatch) break;
    const indent = itemMatch[1].length;
    if (listIndent === null) listIndent = indent;
    if (indent !== listIndent) break;
    const rest = itemMatch[2];
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(rest);
    if (!kv) {
      items.push(unquoteScalar(rest));
      i += 1;
      continue;
    }
    const obj = { [kv[1]]: unquoteScalar(kv[2]) };
    i += 1;
    while (i < lines.length) {
      const cont = lines[i];
      if (!cont.trim()) {
        i += 1;
        continue;
      }
      if (/^\s*-\s/.test(cont)) break;
      const contMatch = /^(\s+)([A-Za-z0-9_-]+):\s*(.*)$/.exec(cont);
      if (!contMatch || contMatch[1].length <= indent) break;
      obj[contMatch[2]] = unquoteScalar(contMatch[3]);
      i += 1;
    }
    items.push(obj);
  }
  return { value: items, next: i };
}

/**
 * The subset of YAML used by claude-plugin frontmatter: scalars, folded
 * blocks, empty arrays, and lists of scalars or flat objects. No dependency.
 */
function parseSimpleYaml(raw) {
  const lines = String(raw).split(/\r?\n/);
  const result = {};
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) {
      i += 1;
      continue;
    }
    const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!match) {
      i += 1;
      continue;
    }
    const key = match[1];
    const indicator = match[2].trim();
    if (indicator === '>' || indicator === '|' || indicator === '>-' || indicator === '|-') {
      const parsed = parseBlockScalar(lines, i + 1);
      result[key] = parsed.value;
      i = parsed.next;
      continue;
    }
    if (indicator === '[]') {
      result[key] = [];
      i += 1;
      continue;
    }
    if (indicator === '') {
      const next = lines[i + 1] || '';
      if (/^\s*-\s/.test(next)) {
        const parsed = parseYamlList(lines, i + 1);
        result[key] = parsed.value;
        i = parsed.next;
        continue;
      }
      result[key] = '';
      i += 1;
      continue;
    }
    result[key] = unquoteScalar(indicator);
    i += 1;
  }
  return result;
}

function splitFrontmatter(markdown) {
  const text = String(markdown).replace(/^\uFEFF/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) {
    return { data: {}, body: text.replace(/^\n+/, '').replace(/\s+$/, '') };
  }
  return {
    data: parseSimpleYaml(match[1]),
    body: text.slice(match[0].length).replace(/^\n+/, '').replace(/\s+$/, ''),
  };
}

function enumerateSkills(root) {
  const skillsDir = path.join(root, 'skills');
  let entries;
  try {
    entries = fs.readdirSync(skillsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const skills = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isSafeName(entry.name)) continue;
    const filePath = containedFile(skillsDir, path.join(skillsDir, entry.name, 'SKILL.md'));
    if (!filePath) continue;
    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }
    const { data } = splitFrontmatter(raw);
    const fmName = typeof data.name === 'string' ? data.name.trim() : '';
    const description = typeof data.description === 'string' ? data.description.trim() : '';
    const resource = {
      uri: `${SKILL_URI_PREFIX}${entry.name}`,
      name: fmName || entry.name,
      mimeType: 'text/markdown',
    };
    if (description) resource.description = description;
    skills.push({ dirName: entry.name, filePath, resource });
  }
  skills.sort((a, b) => a.dirName.localeCompare(b.dirName));
  return skills;
}

function listSkillResources(root) {
  return enumerateSkills(root).map((skill) => skill.resource);
}

function readSkillResource(root, uri) {
  const name = skillNameFromUri(uri);
  if (!name) throw new CatalogError(unknownResourceMessage(uri));
  const skillsDir = path.join(root, 'skills');
  const match = enumerateSkills(root).find((skill) => skill.dirName === name);
  if (!match) throw new CatalogError(unknownResourceMessage(uri));
  const filePath = containedFile(skillsDir, match.filePath);
  if (!filePath) throw new CatalogError(unknownResourceMessage(uri));
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch {
    throw new CatalogError(unknownResourceMessage(uri));
  }
  return {
    uri: match.resource.uri,
    mimeType: 'text/markdown',
    text,
  };
}

function skillNameFromUri(uri) {
  if (typeof uri !== 'string' || !uri.startsWith(SKILL_URI_PREFIX)) return null;
  const name = uri.slice(SKILL_URI_PREFIX.length);
  if (!isSafeName(name)) return null;
  return name;
}

function unknownResourceMessage(uri) {
  return typeof uri === 'string' && uri ? `Unknown resource: ${uri}` : 'Unknown resource';
}

function normalizeArguments(value) {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const args = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    if (typeof item.name !== 'string' || !item.name.trim()) continue;
    const arg = { name: item.name.trim() };
    if (typeof item.description === 'string' && item.description.trim()) {
      arg.description = item.description.trim();
    }
    if (typeof item.required === 'boolean') arg.required = item.required;
    args.push(arg);
  }
  return args.length ? args : undefined;
}

function enumerateCommands(root) {
  const commandsDir = path.join(root, 'commands');
  let entries;
  try {
    entries = fs.readdirSync(commandsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const commands = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const stem = entry.name.slice(0, -'.md'.length);
    if (!isSafeName(stem)) continue;
    const filePath = containedFile(commandsDir, path.join(commandsDir, entry.name));
    if (!filePath) continue;
    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }
    const { data, body } = splitFrontmatter(raw);
    const fmName = typeof data.name === 'string' ? data.name.trim() : '';
    const description = typeof data.description === 'string' ? data.description.trim() : '';
    commands.push({
      name: isSafeName(fmName) ? fmName : stem,
      description,
      arguments: normalizeArguments(data.arguments),
      body,
      filePath,
    });
  }
  commands.sort((a, b) => a.name.localeCompare(b.name));
  return commands;
}

function listPromptDefinitions(root) {
  return enumerateCommands(root).map((command) => {
    const prompt = { name: command.name };
    if (command.description) prompt.description = command.description;
    if (command.arguments) prompt.arguments = command.arguments;
    return prompt;
  });
}

function argumentLines(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return [];
  const lines = [];
  for (const [key, value] of Object.entries(args)) {
    if (typeof key !== 'string' || !key || /[\r\n:]/.test(key)) continue;
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue;
    lines.push(`${key}: ${String(value)}`);
  }
  return lines;
}

function getPrompt(root, name, args) {
  const shown = typeof name === 'string' ? name : '';
  if (!isSafeName(shown)) throw new CatalogError(shown ? `Unknown prompt: ${shown}` : 'Unknown prompt');
  const match = enumerateCommands(root).find((command) => command.name === shown);
  if (!match) throw new CatalogError(`Unknown prompt: ${shown}`);
  const lines = argumentLines(args);
  const text = lines.length ? `${match.body}\n\n${lines.join('\n')}` : match.body;
  const result = {
    messages: [
      {
        role: 'user',
        content: { type: 'text', text },
      },
    ],
  };
  if (match.description) result.description = match.description;
  return result;
}

module.exports = {
  CatalogError,
  resolvePluginRoot,
  listSkillResources,
  readSkillResource,
  listPromptDefinitions,
  getPrompt,
};
