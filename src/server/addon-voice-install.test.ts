import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = join(here, '../..');

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'beacon-addon-voice-'));
  dirs.push(dir);
  return dir;
}

function intentNames(yaml: string): string[] {
  return yaml.split('\n').flatMap((line) => {
    const match = line.match(/^ {2}([A-Za-z][A-Za-z0-9_]*):\s*$/);
    return match ? [match[1]] : [];
  });
}

function sentencesByIntent(yaml: string): Record<string, string[]> {
  const intents: Record<string, string[]> = {};
  let current: string | null = null;
  let inSentences = false;
  for (const line of yaml.split('\n')) {
    const intent = line.match(/^ {2}([A-Za-z][A-Za-z0-9_]*):\s*$/);
    if (intent) {
      current = intent[1];
      intents[current] = [];
      inSentences = false;
      continue;
    }
    if (/^\s+- sentences:\s*$/.test(line)) {
      inSentences = true;
      continue;
    }
    if (!inSentences || !current) continue;
    const sentence = line.match(/^\s+- "(.+)"\s*$/);
    if (sentence) {
      intents[current].push(sentence[1]);
      continue;
    }
    if (/^\s+[A-Za-z0-9_]+:/.test(line)) inSentences = false;
  }
  return intents;
}

function slots(sentences: string[]): string[] {
  const found = new Set<string>();
  for (const sentence of sentences) {
    for (const match of sentence.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
      found.add(match[1]);
    }
  }
  return [...found].sort();
}

function assertBalanced(sentence: string) {
  const pairs: Record<string, string> = { '[': ']', '(': ')', '{': '}' };
  const stack: string[] = [];
  for (const char of sentence) {
    if (pairs[char]) {
      stack.push(pairs[char]);
      continue;
    }
    if (char === ']' || char === ')' || char === '}') {
      expect(stack.pop(), sentence).toBe(char);
    }
  }
  expect(stack, sentence).toEqual([]);
}

function voiceInstallFunctions(): string {
  const runSh = readFileSync(join(packageRoot, 'run.sh'), 'utf8');
  const start = runSh.indexOf('# beacon-voice-install:begin');
  const end = runSh.indexOf('# beacon-voice-install:end');
  if (start < 0 || end <= start) {
    throw new Error('voice install markers missing from run.sh');
  }
  return runSh.slice(start, end);
}

function runInstaller(env: NodeJS.ProcessEnv, body = 'install_beacon_voice_config'): string {
  const script = [
    'set -euo pipefail',
    'bashio::log.info() { printf \'INFO: %s\\n\' "$*"; }',
    'bashio::log.warning() { printf \'WARNING: %s\\n\' "$*"; }',
    voiceInstallFunctions(),
    body,
    '',
  ].join('\n');
  return execFileSync('bash', ['-c', script], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

function writeMounts(dir: string, mountPoint: string | null): string {
  const file = join(dir, 'mounts');
  writeFileSync(file, mountPoint ? `tmpfs ${mountPoint} tmpfs rw 0 0\n` : '');
  return file;
}

function writeSources(dir: string): { sentences: string; intents: string } {
  const sentences = join(dir, 'sentences');
  mkdirSync(join(sentences, 'en'), { recursive: true });
  mkdirSync(join(sentences, 'de'), { recursive: true });
  writeFileSync(join(sentences, 'en', 'beacon.yaml'), 'language: en\n');
  writeFileSync(join(sentences, 'de', 'beacon.yaml'), 'language: de\n');
  const intents = join(dir, 'beacon-intent.yaml');
  writeFileSync(intents, 'BeaconAddItem:\n');
  return { sentences, intents };
}

describe('add-on voice sentence install', () => {
  it('maps the Home Assistant config read-write at the default mount', () => {
    const text = readFileSync(join(packageRoot, 'beacon/config.yaml'), 'utf8');
    const map = text.split(/^map:\s*$/m)[1]?.split(/^\S/m)[0] ?? '';
    expect(map).toContain('- type: homeassistant_config');
    expect(map).toContain('read_only: false');
    expect(map).not.toMatch(/^\s*path:/m);
    expect(map).not.toContain('type: media');
    expect(text).toContain('photo_directory: "/media/beacon/photos"');
  });

  it('ships the same intents in German and English, and the image copies that directory', () => {
    const english = readFileSync(join(packageRoot, 'custom_sentences/en/beacon.yaml'), 'utf8');
    const german = readFileSync(join(packageRoot, 'custom_sentences/de/beacon.yaml'), 'utf8');
    expect(german).toBe(readFileSync(join(packageRoot, 'beacon/custom_sentences/de/beacon.yaml'), 'utf8'));
    expect(english).toBe(readFileSync(join(packageRoot, 'beacon/custom_sentences/en/beacon.yaml'), 'utf8'));
    expect(english).toMatch(/^language:\s*en\s*$/m);
    expect(german).toMatch(/^language:\s*de\s*$/m);
    expect(german).toContain('öffne den {view}');

    const englishNames = intentNames(english);
    const germanNames = intentNames(german);
    expect(germanNames).toEqual(englishNames);
    expect(englishNames.length).toBeGreaterThan(0);

    const englishSentences = sentencesByIntent(english);
    const germanSentences = sentencesByIntent(german);
    for (const name of englishNames) {
      expect(germanSentences[name]?.length, name).toBeGreaterThan(0);
      expect(slots(germanSentences[name]), name).toEqual(slots(englishSentences[name]));
      for (const sentence of germanSentences[name]) {
        expect(sentence, name).not.toMatch(/[<>]/);
        assertBalanced(sentence);
      }
    }

    for (const dockerfile of ['Dockerfile', 'beacon/Dockerfile']) {
      expect(readFileSync(join(packageRoot, dockerfile), 'utf8')).toContain(
        'COPY custom_sentences/ /app/custom_sentences/',
      );
    }
  });

  it('installs into the mounted Home Assistant config and logs that path', () => {
    const dir = tempDir();
    const home = join(dir, 'homeassistant');
    const legacy = join(dir, 'config');
    mkdirSync(home);
    mkdirSync(legacy);
    writeFileSync(join(legacy, 'configuration.yaml'), 'default_config:\n');
    const sources = writeSources(dir);
    const output = runInstaller({
      BEACON_HA_CONFIG_HOMEASSISTANT: home,
      BEACON_HA_CONFIG_LEGACY: legacy,
      BEACON_PROC_MOUNTS: writeMounts(dir, home),
      BEACON_SENTENCES_ROOT: sources.sentences,
      BEACON_INTENTS_SRC: sources.intents,
    });

    expect(output).toContain(`INFO: Installing Beacon voice files into ${home}`);
    expect(output).toContain(`INFO: Installed Beacon voice sentences to ${home}/custom_sentences/en/`);
    expect(output).toContain(`INFO: Installed Beacon voice sentences to ${home}/custom_sentences/de/`);
    expect(output).toContain(`INFO: Installed Beacon voice intents to ${home}/custom_intents/`);
    expect(output).not.toContain('WARNING:');
    expect(readFileSync(join(home, 'custom_sentences/de/beacon.yaml'), 'utf8')).toBe('language: de\n');
    expect(readFileSync(join(home, 'custom_intents/beacon.yaml'), 'utf8')).toBe('BeaconAddItem:\n');
    expect(existsSync(join(legacy, 'custom_sentences'))).toBe(false);
  });

  it('uses /config only when that directory is a Home Assistant config', () => {
    const dir = tempDir();
    const home = join(dir, 'homeassistant');
    const legacy = join(dir, 'config');
    mkdirSync(home);
    mkdirSync(legacy);
    writeFileSync(join(legacy, 'configuration.yaml'), 'default_config:\n');
    const sources = writeSources(dir);
    const env = {
      BEACON_HA_CONFIG_HOMEASSISTANT: home,
      BEACON_HA_CONFIG_LEGACY: legacy,
      BEACON_PROC_MOUNTS: writeMounts(dir, null),
      BEACON_SENTENCES_ROOT: sources.sentences,
      BEACON_INTENTS_SRC: sources.intents,
    };

    const output = runInstaller(env);
    expect(output).toContain(`INFO: Installing Beacon voice files into ${legacy}`);
    expect(existsSync(join(legacy, 'custom_sentences/en/beacon.yaml'))).toBe(true);
    expect(existsSync(join(legacy, 'custom_sentences/de/beacon.yaml'))).toBe(true);
    expect(existsSync(join(home, 'custom_sentences'))).toBe(false);

    rmSync(join(legacy, 'configuration.yaml'));
    const bare = tempDir();
    const bareLegacy = join(bare, 'config');
    mkdirSync(join(bareLegacy, 'custom_sentences/en'), { recursive: true });
    const warned = runInstaller({
      ...env,
      BEACON_HA_CONFIG_LEGACY: bareLegacy,
      BEACON_PROC_MOUNTS: writeMounts(bare, null),
    });
    expect(warned).toContain('WARNING: Home Assistant config is not mounted, so Beacon voice sentences were not installed.');
    expect(warned).not.toContain('Installed Beacon voice sentences');
    expect(existsSync(join(bareLegacy, 'custom_sentences/en/beacon.yaml'))).toBe(false);
  });

  it('treats configuration.yaml under the homeassistant path as a real config when mounts cannot be read', () => {
    const dir = tempDir();
    const home = join(dir, 'homeassistant');
    mkdirSync(home);
    writeFileSync(join(home, 'configuration.yaml'), 'default_config:\n');
    const sources = writeSources(dir);
    const output = runInstaller({
      BEACON_HA_CONFIG_HOMEASSISTANT: home,
      BEACON_HA_CONFIG_LEGACY: join(dir, 'missing-config'),
      BEACON_PROC_MOUNTS: join(dir, 'no-such-mounts'),
      BEACON_SENTENCES_ROOT: sources.sentences,
      BEACON_INTENTS_SRC: sources.intents,
    });
    expect(output).toContain(`INFO: Installing Beacon voice files into ${home}`);
    expect(existsSync(join(home, 'custom_sentences/de/beacon.yaml'))).toBe(true);
  });
});
