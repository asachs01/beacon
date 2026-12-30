import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const VALID_KEY = 'e'.repeat(32);

function fixture(): { dir: string; marker: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'beacon-mcp-run-'));
  mkdirSync(path.join(dir, 'dist'));
  mkdirSync(path.join(dir, 'lib'));
  writeFileSync(path.join(dir, 'dist', 'index.html'), '<html><head></head><body></body></html>');
  writeFileSync(path.join(dir, 'lib', 'runtime-config.cjs'), [
    "'use strict';",
    'function renderRuntimeConfig() { return "window.__BEACON_CONFIG__ = {};"; }',
    'module.exports = { renderRuntimeConfig };',
    '',
  ].join('\n'));
  writeFileSync(path.join(dir, 'server.cjs'), 'process.exit(0);\n');
  writeFileSync(path.join(dir, 'mcp-server.cjs'), [
    "'use strict';",
    'const fs = require("fs");',
    'fs.writeFileSync(process.env.BEACON_MCP_MARKER, JSON.stringify({',
    '  pid: process.pid,',
    '  ppid: process.ppid,',
    '  transport: process.env.MCP_TRANSPORT || "",',
    '  keyLength: String(process.env.MCP_API_KEY || "").length,',
    '}));',
    'setInterval(() => {}, 1000);',
    '',
  ].join('\n'));
  return { dir, marker: path.join(dir, 'mcp-started') };
}

function stopStarted(marker: string) {
  try {
    const info = JSON.parse(readFileSync(marker, 'utf8')) as { pid: number; ppid: number };
    try { process.kill(info.ppid, 'SIGKILL'); } catch { /* already gone */ }
    try { process.kill(info.pid, 'SIGKILL'); } catch { /* already gone */ }
  } catch {
    /* marker was not written */
  }
}

async function run(script: string, env: Record<string, string>, dir: string) {
  const child = spawn('bash', ['-u', script], {
    cwd: root,
    detached: true,
    env: {
      ...process.env,
      SUPERVISOR_TOKEN: '',
      MCP_ENABLED: 'false',
      MCP_API_KEY: '',
      BEACON_APP_DIR: dir,
      PATH: process.env.PATH,
      ...env,
    },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
  const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
  return {
    code,
    output: `${stdout}\n${stderr}`,
    stop() {
      if (!child.pid) return;
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* group already gone */ }
      child.stdout.destroy();
      child.stderr.destroy();
    },
  };
}

async function waitForMarker(marker: string) {
  const started = Date.now();
  while (Date.now() - started < 5000) {
    try {
      const raw = readFileSync(marker, 'utf8');
      JSON.parse(raw);
      return raw;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }
  throw new Error(`MCP process did not write ${marker}`);
}

describe('run.sh MCP gate', () => {
  const dirs: string[] = [];
  const markers: string[] = [];

  afterEach(() => {
    for (const marker of markers.splice(0)) stopStarted(marker);
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('does not start MCP when it is disabled', async () => {
    const { dir, marker } = fixture();
    dirs.push(dir);
    markers.push(marker);
    const result = await run('run.sh', { BEACON_MCP_MARKER: marker, MCP_ENABLED: 'false', MCP_API_KEY: VALID_KEY }, dir);
    try {
      expect(result.code).toBe(0);
      expect(result.output).toContain('MCP server is disabled.');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(() => readFileSync(marker, 'utf8')).toThrow();
    } finally {
      result.stop();
    }
  });

  it('does not start MCP when the add-on option is on but the key is missing or short', async () => {
    for (const key of ['', 'f'.repeat(31)]) {
      const { dir, marker } = fixture();
      dirs.push(dir);
      markers.push(marker);
      const result = await run('scripts/mcp-run-addon.sh', {
        BEACON_MCP_MARKER: marker,
        MOCK_MCP_ENABLED: 'true',
        MOCK_MCP_API_KEY: key,
        BEACON_RUN_SH: path.join(root, 'run.sh'),
      }, dir);
      try {
        expect(result.code).toBe(0);
        expect(result.output).toContain('mcp_api_key is missing or shorter than 32 characters');
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(() => readFileSync(marker, 'utf8')).toThrow();
      } finally {
        result.stop();
      }
    }
  });

  it('starts MCP from the add-on only when the option is on and the key is 32 characters', async () => {
    const disabled = fixture();
    dirs.push(disabled.dir);
    markers.push(disabled.marker);
    const off = await run('scripts/mcp-run-addon.sh', {
      BEACON_MCP_MARKER: disabled.marker,
      MOCK_MCP_ENABLED: 'false',
      MOCK_MCP_API_KEY: VALID_KEY,
      BEACON_RUN_SH: path.join(root, 'run.sh'),
    }, disabled.dir);
    try {
      expect(off.output).toContain('MCP server is disabled.');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(() => readFileSync(disabled.marker, 'utf8')).toThrow();
    } finally {
      off.stop();
    }

    const enabled = fixture();
    dirs.push(enabled.dir);
    markers.push(enabled.marker);
    const on = await run('scripts/mcp-run-addon.sh', {
      BEACON_MCP_MARKER: enabled.marker,
      MOCK_MCP_ENABLED: 'true',
      MOCK_MCP_API_KEY: VALID_KEY,
      BEACON_RUN_SH: path.join(root, 'run.sh'),
    }, enabled.dir);
    try {
      expect(on.code).toBe(0);
      expect(on.output).toContain('Starting MCP HTTP server on port 3001.');
      const info = JSON.parse(await waitForMarker(enabled.marker)) as { transport: string; keyLength: number };
      expect(info.transport).toBe('http');
      expect(info.keyLength).toBe(32);
    } finally {
      on.stop();
    }
  });
});
