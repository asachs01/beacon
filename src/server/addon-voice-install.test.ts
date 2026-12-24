import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');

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
    for (const match of sentence.matchAll(/\{([A-Za-z0-9_]+)\}/g)) found.add(match[1]);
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

describe('voice sentences stay out of the Home Assistant config mount', () => {
  it('does not map homeassistant_config', () => {
    const text = readFileSync(join(packageRoot, 'beacon/config.yaml'), 'utf8');
    expect(text).not.toMatch(/homeassistant_config/);
    // HTTPS reads the certificate directory only. No other mount, so the
    // add-on still cannot see Home Assistant's config or secrets.yaml.
    const mapBlock = text.split(/^map:\s*$/m)[1]?.split(/^\S/m)[0] ?? '';
    const entries = [...mapBlock.matchAll(/^\s+-\s+(\S+)\s*$/gm)].map((match) => match[1]);
    expect(entries).toEqual(['ssl:ro']);
  });

  it('does not copy sentences from run.sh or write secrets.yaml', () => {
    const runSh = readFileSync(join(packageRoot, 'run.sh'), 'utf8');
    expect(runSh).toBe(readFileSync(join(packageRoot, 'beacon/run.sh'), 'utf8'));
    expect(runSh).not.toMatch(/custom_sentences|custom_intents|Installed Beacon voice|secrets\.yaml/);
    const server = readFileSync(join(packageRoot, 'server.cjs'), 'utf8');
    expect(server).not.toMatch(/secrets\.yaml|ensureBeaconToken|ha-secrets-token/);
    for (const name of readdirSync(join(packageRoot, 'lib'))) {
      if (!name.endsWith('.cjs')) continue;
      const source = readFileSync(join(packageRoot, 'lib', name), 'utf8');
      expect(source, name).not.toMatch(/ensureBeaconToken|added beacon_token|writeFile(?:Sync)?\([\s\S]{0,160}secrets\.yaml/);
    }
  });

  it('ships the same intents in German and English, and the image copies that directory', () => {
    const english = readFileSync(join(packageRoot, 'custom_sentences/en/beacon.yaml'), 'utf8');
    const german = readFileSync(join(packageRoot, 'custom_sentences/de/beacon.yaml'), 'utf8');
    expect(german).toBe(readFileSync(join(packageRoot, 'beacon/custom_sentences/de/beacon.yaml'), 'utf8'));
    expect(english).toBe(readFileSync(join(packageRoot, 'beacon/custom_sentences/en/beacon.yaml'), 'utf8'));
    expect(english).toMatch(/^language:\s*en\s*$/m);
    expect(german).toMatch(/^language:\s*de\s*$/m);
    expect(german).toContain('(zeig[e] [mir]|öffne) [(den|die|das)] {view}');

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
});
