import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const { handleMessage } = require(join(root, 'mcp-server.cjs'));

const REAL_SKILLS = [
  'beacon://skills/calendar',
  'beacon://skills/chores',
  'beacon://skills/dashboard',
  'beacon://skills/grocery',
  'beacon://skills/mcp-server',
  'beacon://skills/meal-plans',
  'beacon://skills/music',
  'beacon://skills/weather',
];

type Rpc = {
  result?: {
    capabilities?: { tools?: unknown; resources?: unknown; prompts?: unknown };
    resources?: Array<{ uri: string; name: string; description?: string; mimeType?: string }>;
    contents?: Array<{ uri: string; mimeType?: string; text?: string }>;
    prompts?: Array<{
      name: string;
      description?: string;
      arguments?: Array<{ name: string; description?: string; required?: boolean }>;
    }>;
    description?: string;
    messages?: Array<{ role: string; content: { type: string; text: string } }>;
  };
  error?: { code: number; message: string };
};

function rpc(method: string, params?: Record<string, unknown>): Promise<Rpc> {
  return handleMessage({ jsonrpc: '2.0', id: 1, method, params });
}

describe('MCP plugin skills and prompts', () => {
  const previous = process.env.BEACON_PLUGIN_ROOT;
  const temps: string[] = [];

  afterEach(() => {
    if (previous === undefined) delete process.env.BEACON_PLUGIN_ROOT;
    else process.env.BEACON_PLUGIN_ROOT = previous;
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('lists every skill and reads its markdown', async () => {
    delete process.env.BEACON_PLUGIN_ROOT;
    const listed = await rpc('resources/list');
    const resources = listed.result?.resources ?? [];
    expect(resources.map((resource) => resource.uri).sort()).toEqual([...REAL_SKILLS].sort());
    for (const resource of resources) {
      expect(resource.mimeType).toBe('text/markdown');
      expect(resource.name.length).toBeGreaterThan(0);
      expect(resource.uri).toBe(`beacon://skills/${resource.uri.slice('beacon://skills/'.length)}`);
    }

    const chores = resources.find((resource) => resource.uri === 'beacon://skills/chores');
    expect(chores?.name).toBe('chores');
    expect(chores?.description).toMatch(/family chores in Beacon/);
    expect(chores?.description).not.toMatch(/\n/);

    const read = await rpc('resources/read', { uri: 'beacon://skills/chores' });
    expect(read.error).toBeUndefined();
    const content = read.result?.contents?.[0];
    expect(content).toMatchObject({
      uri: 'beacon://skills/chores',
      mimeType: 'text/markdown',
    });
    expect(content?.text).toContain('# Beacon Chores');
    expect(content?.text).toContain('triggers:');
    expect(content?.text?.startsWith('---')).toBe(true);
  });

  it('picks up a skill directory added after the server loaded', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'beacon-plugin-'));
    temps.push(dir);
    mkdirSync(path.join(dir, 'skills', 'harbor-extra'), { recursive: true });
    writeFileSync(
      path.join(dir, 'skills', 'harbor-extra', 'SKILL.md'),
      `---
name: Harbor Extra
description: >
  A skill added later
  without a server change.
---

# Extra skill
`,
    );
    mkdirSync(path.join(dir, 'commands'), { recursive: true });
    process.env.BEACON_PLUGIN_ROOT = dir;

    const first = await rpc('resources/list');
    expect(first.result?.resources).toEqual([
      {
        uri: 'beacon://skills/harbor-extra',
        name: 'Harbor Extra',
        description: 'A skill added later without a server change.',
        mimeType: 'text/markdown',
      },
    ]);

    mkdirSync(path.join(dir, 'skills', 'second-skill'), { recursive: true });
    writeFileSync(
      path.join(dir, 'skills', 'second-skill', 'SKILL.md'),
      '---\ndescription: Second\n---\n\n# Second\n',
    );
    const second = await rpc('resources/list');
    expect(second.result?.resources?.map((resource) => resource.uri)).toEqual([
      'beacon://skills/harbor-extra',
      'beacon://skills/second-skill',
    ]);
    expect(second.result?.resources?.find((resource) => resource.uri.endsWith('second-skill'))?.name).toBe(
      'second-skill',
    );

    const read = await rpc('resources/read', { uri: 'beacon://skills/second-skill' });
    expect(read.result?.contents?.[0]?.text).toContain('# Second');
  });

  it('rejects unknown resources and does not follow a client path', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'beacon-plugin-escape-'));
    temps.push(dir);
    const secret = 'TOP-SECRET-SENTINEL-do-not-leak';
    writeFileSync(path.join(dir, 'secret.md'), secret);
    mkdirSync(path.join(dir, 'skills', 'chores'), { recursive: true });
    writeFileSync(path.join(dir, 'skills', 'chores', 'SKILL.md'), '---\ndescription: Safe\n---\n\n# Safe\n');
    mkdirSync(path.join(dir, 'outside'));
    writeFileSync(path.join(dir, 'outside', 'SKILL.md'), secret);
    symlinkSync(path.join(dir, 'outside'), path.join(dir, 'skills', 'linked'));
    process.env.BEACON_PLUGIN_ROOT = dir;

    const listed = await rpc('resources/list');
    expect(listed.result?.resources?.map((resource) => resource.uri)).toEqual(['beacon://skills/chores']);
    expect(JSON.stringify(listed)).not.toContain(secret);

    const attacks = [
      'beacon://skills/does-not-exist',
      'beacon://skills/../secret.md',
      'beacon://skills/../../etc/passwd',
      'beacon://skills/chores/../../secret.md',
      'beacon://skills/chores/SKILL.md',
      'beacon://skills/linked',
      'beacon://skills/%2e%2e/secret.md',
      'file:///etc/passwd',
      '../secret.md',
      path.join(dir, 'secret.md'),
    ];
    for (const uri of attacks) {
      const response = await rpc('resources/read', { uri });
      expect(response.result, uri).toBeUndefined();
      expect(response.error?.code, uri).toBe(-32602);
      expect(response.error?.message, uri).toMatch(/Unknown resource/);
      expect(response.error?.message, uri).toContain(uri);
      expect(JSON.stringify(response), uri).not.toContain(secret);
      expect(JSON.stringify(response), uri).not.toContain('root:x:0:0');
    }

    const missingName = await rpc('resources/read', {});
    expect(missingName.error?.code).toBe(-32602);
    expect(missingName.error?.message).toMatch(/Unknown resource/);
  });

  it('lists slash commands as prompts and returns the command body', async () => {
    delete process.env.BEACON_PLUGIN_ROOT;
    const listed = await rpc('prompts/list');
    const prompts = listed.result?.prompts ?? [];
    expect(prompts.map((prompt) => prompt.name)).toEqual([
      'chore-status',
      'create-chore',
      'family-schedule',
      'whats-for-dinner',
    ]);

    const create = prompts.find((prompt) => prompt.name === 'create-chore');
    expect(create?.description).toMatch(/Create a new family chore/);
    expect(create?.arguments?.find((arg) => arg.name === 'name')).toMatchObject({ required: true });
    expect(create?.arguments?.find((arg) => arg.name === 'assigned_to')?.required).toBe(false);
    expect(create?.arguments?.map((arg) => arg.name)).toEqual([
      'name',
      'assigned_to',
      'frequency',
      'days',
      'value',
      'icon',
    ]);

    const status = prompts.find((prompt) => prompt.name === 'chore-status');
    expect(status?.arguments).toBeUndefined();
    expect(prompts.find((prompt) => prompt.name === 'family-schedule')?.arguments).toEqual([
      {
        name: 'days',
        description: 'Number of days to show (default 1 = today only)',
        required: false,
      },
    ]);
    expect(prompts.find((prompt) => prompt.name === 'whats-for-dinner')?.arguments?.[0]?.name).toBe('date');

    const got = await rpc('prompts/get', { name: 'create-chore' });
    expect(got.error).toBeUndefined();
    const text = got.result?.messages?.[0]?.content.text ?? '';
    expect(got.result?.messages).toEqual([
      { role: 'user', content: { type: 'text', text } },
    ]);
    expect(text.startsWith('# Create Chore')).toBe(true);
    expect(text).not.toContain('required: true');
    expect(text).not.toContain('Create a new family chore in Beacon with assignments and payout');
    expect(got.result?.description).toBe(
      'Create a new family chore in Beacon with assignments and payout',
    );

    const withArgs = await rpc('prompts/get', {
      name: 'create-chore',
      arguments: { name: 'Walk the dog', assigned_to: 'Lennon, Elliott', ignored: { nested: true } },
    });
    const rendered = withArgs.result?.messages?.[0]?.content.text ?? '';
    expect(rendered.startsWith('# Create Chore')).toBe(true);
    expect(rendered.endsWith('name: Walk the dog\nassigned_to: Lennon, Elliott')).toBe(true);
    expect(rendered).not.toContain('nested');
  });

  it('rejects unknown prompt names, including path traversal', async () => {
    delete process.env.BEACON_PLUGIN_ROOT;
    for (const name of ['no-such-command', '../skills/chores/SKILL', '..', 'create-chore.md', 'commands/create-chore']) {
      const response = await rpc('prompts/get', { name });
      expect(response.result, name).toBeUndefined();
      expect(response.error?.code, name).toBe(-32602);
      expect(response.error?.message, name).toBe(`Unknown prompt: ${name}`);
    }
    const missing = await rpc('prompts/get', {});
    expect(missing.error?.message).toBe('Unknown prompt');
  });

  it('advertises resources and prompts from initialize', async () => {
    const init = await rpc('initialize', {});
    expect(init.result?.capabilities).toEqual({ tools: {}, resources: {}, prompts: {} });
  });

  it('points a marketplace install at the running HTTP server', () => {
    const raw = readFileSync(join(root, 'claude-plugin/.mcp.json'), 'utf8');
    expect(raw).not.toContain('mcp-server.cjs');
    expect(raw).not.toContain('CLAUDE_PLUGIN_ROOT');
    expect(JSON.parse(raw)).toEqual({
      mcpServers: {
        beacon: {
          type: 'http',
          url: '${BEACON_URL}',
          headers: { Authorization: 'Bearer ${BEACON_MCP_KEY}' },
        },
      },
    });
  });
});
