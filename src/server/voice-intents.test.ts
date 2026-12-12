import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseIntent, resolveTodoEntity } from '../../lib/voice-intents.cjs';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = join(here, '../..');

function voiceYaml(name: 'sentences' | 'intents'): { primary: string; copy: string } {
  const relative = name === 'sentences'
    ? 'custom_sentences/en/beacon.yaml'
    : 'custom_intents/beacon.yaml';
  const direct = join(packageRoot, relative);
  const nested = join(packageRoot, 'beacon', relative);
  const parent = join(packageRoot, '..', relative);
  if (existsSync(direct) && existsSync(nested)) {
    return { primary: readFileSync(nested, 'utf8'), copy: readFileSync(direct, 'utf8') };
  }
  if (existsSync(direct) && existsSync(parent)) {
    return { primary: readFileSync(direct, 'utf8'), copy: readFileSync(parent, 'utf8') };
  }
  throw new Error(`Could not find both copies of ${relative}`);
}

function extractSentences(yaml: string): Record<string, string[]> {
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

function intentBlocks(yaml: string): Record<string, string> {
  const blocks: Record<string, string> = {};
  let name = '';
  let lines: string[] = [];
  const flush = () => {
    if (name) blocks[name] = lines.join('\n');
  };
  for (const line of yaml.split('\n')) {
    const match = line.match(/^([A-Za-z][A-Za-z0-9_]*):/);
    if (match) {
      flush();
      name = match[1];
      lines = [line];
    } else if (name) {
      lines.push(line);
    }
  }
  flush();
  return blocks;
}

function expandOptionals(sentence: string): string[] {
  const match = /\[([^[\]]+)\]/.exec(sentence);
  if (!match || match.index === undefined) {
    return [sentence.replace(/\s+/g, ' ').trim()];
  }
  const before = sentence.slice(0, match.index);
  const after = sentence.slice(match.index + match[0].length);
  return [
    ...expandOptionals(`${before}${match[1]}${after}`),
    ...expandOptionals(`${before}${after}`),
  ].map((value) => value.replace(/\s+/g, ' ').trim());
}

const SLOT_SAMPLES: Record<string, string> = {
  item: 'milk',
  list_name: 'grocery',
  chore: 'dishes',
  name: 'Alex',
  view: 'calendar',
  duration: '5 minutes',
};

function concretePhrases(sentence: string): string[] {
  return expandOptionals(sentence).map((expanded) => expanded.replace(
    /\{([A-Za-z0-9_]+)\}/g,
    (_match, slot: string) => {
      const sample = SLOT_SAMPLES[slot];
      if (!sample) throw new Error(`No sample value for slot {${slot}}`);
      return sample;
    },
  ));
}

const WALL_INTENT: Record<string, string> = {
  BeaconAddItem: 'add_item',
  BeaconCheckOffItem: 'complete_item',
  BeaconUncheckItem: 'uncheck_item',
  BeaconCompleteChore: 'complete_chore',
  BeaconCompleteChoreByPerson: 'complete_chore',
  BeaconCalendarToday: 'calendar',
  BeaconShowView: 'navigate',
  BeaconChoreStatus: 'chores_left',
  BeaconChoreStatusByPerson: 'chores_left',
};

describe('parseIntent routing', () => {
  it('routes chore phrases to complete_chore, including a person', () => {
    expect(parseIntent('mark dishes as done')).toMatchObject({
      name: 'complete_chore',
      chore: 'dishes',
      memberName: '',
    });
    expect(parseIntent('complete the dishes chore')).toMatchObject({
      name: 'complete_chore',
      chore: 'dishes',
    });
    expect(parseIntent('I finished vacuuming')).toMatchObject({
      name: 'complete_chore',
      chore: 'vacuuming',
      memberName: '',
    });
    expect(parseIntent('the dishes are done')).toMatchObject({
      name: 'complete_chore',
      chore: 'dishes',
    });
    expect(parseIntent('Alex finished vacuuming')).toMatchObject({
      name: 'complete_chore',
      chore: 'vacuuming',
      memberName: 'Alex',
    });
    expect(parseIntent('Sam did the laundry chore')).toMatchObject({
      name: 'complete_chore',
      chore: 'laundry',
      memberName: 'Sam',
    });
  });

  it('keeps grocery adds on the todo list path', () => {
    expect(parseIntent('add milk to the grocery list')).toMatchObject({
      name: 'add_item',
      domain: 'todo',
      service: 'add_item',
      data: { item: 'milk' },
      entityHint: 'grocery',
    });
    expect(parseIntent('put eggs on the shopping list')).toMatchObject({
      name: 'add_item',
      data: { item: 'eggs' },
      entityHint: 'shopping',
    });
  });

  it('reads remaining chores from the family chart, not a todo list', () => {
    expect(parseIntent('what chores are left')).toMatchObject({
      name: 'chores_left',
      memberName: '',
    });
    expect(parseIntent('any chores left')).toMatchObject({ name: 'chores_left', memberName: '' });
    expect(parseIntent('what needs to be done')).toMatchObject({ name: 'chores_left' });
    expect(parseIntent('show the chore list')).toMatchObject({ name: 'chores_left', memberName: '' });
    expect(parseIntent('what chores does Ada have left')).toMatchObject({
      name: 'chores_left',
      memberName: 'Ada',
    });
    expect(parseIntent("what's left for Bo")).toMatchObject({
      name: 'chores_left',
      memberName: 'Bo',
    });
    expect(parseIntent('show the chores')).toMatchObject({ name: 'navigate', view: 'chores' });
  });

  it('reads today from calendar phrases', () => {
    expect(parseIntent("what's on the calendar today")).toMatchObject({ name: 'calendar', fetch: 'calendar' });
    expect(parseIntent('what is on the calendar')).toMatchObject({ name: 'calendar' });
    expect(parseIntent('any events today')).toMatchObject({ name: 'calendar' });
    expect(parseIntent("show today's calendar")).toMatchObject({ name: 'calendar' });
  });

  it('leaves check-off and bare complete as todo items', () => {
    expect(parseIntent('check off milk')).toMatchObject({
      name: 'complete_item',
      domain: 'todo',
      service: 'update_item',
      data: { item: 'milk', status: 'completed' },
    });
    expect(parseIntent('please check off the milk')).toMatchObject({
      name: 'complete_item',
      data: { item: 'milk', status: 'completed' },
      response: 'Marked milk as done',
    });
    expect(parseIntent('finish the report')).toMatchObject({
      name: 'complete_item',
      data: { item: 'report' },
    });
    expect(parseIntent('uncheck milk')).toMatchObject({
      name: 'uncheck_item',
      domain: 'todo',
      service: 'update_item',
      data: { item: 'milk', status: 'needs_action' },
      response: 'Unchecked milk',
    });
    expect(parseIntent('please uncheck the milk.')).toMatchObject({
      name: 'uncheck_item',
      data: { item: 'milk', status: 'needs_action' },
    });
    expect(parseIntent('mark dishes as done')?.name).toBe('complete_chore');
    expect(parseIntent('complete the dishes chore')?.name).toBe('complete_chore');
  });

  it('still routes navigation, music, and unknown text', () => {
    expect(parseIntent('show the calendar')).toMatchObject({
      name: 'navigate',
      navigation: true,
      view: 'calendar',
    });
    expect(parseIntent('switch to the grocery view')).toMatchObject({
      name: 'navigate',
      view: 'grocery',
    });
    expect(parseIntent('play music')).toMatchObject({ name: 'play_music', service: 'media_play' });
    expect(parseIntent('set volume to 40')).toMatchObject({
      name: 'set_volume',
      data: { volume_level: 0.4 },
    });
    expect(parseIntent('what is the weather')).toMatchObject({ name: 'weather', fetch: 'weather' });
    expect(parseIntent('hello there')).toBeNull();
  });
});

describe('Assist sentences match the wall parser', () => {
  const sentenceFiles = voiceYaml('sentences');
  const intentFiles = voiceYaml('intents');
  const sentences = extractSentences(sentenceFiles.primary);

  it('keeps the sentence and intent files identical at the repo root and under beacon/', () => {
    expect(sentenceFiles.copy).toBe(sentenceFiles.primary);
    expect(intentFiles.copy).toBe(intentFiles.primary);
  });

  it('keeps Beacon chore phrases unchanged', () => {
    expect(sentences.BeaconCompleteChore).toEqual([
      'mark {chore} as done',
      'mark {chore} as complete',
      'complete [the] {chore} chore',
      '{chore} is done',
      'I finished {chore}',
      'finished {chore}',
    ]);
    expect(sentences.BeaconCompleteChoreByPerson).toEqual([
      '{name} finished {chore}',
      '{name} completed {chore}',
      '{name} did {chore}',
      '{name} did [the] {chore} chore',
    ]);
    const choreText = [
      ...sentences.BeaconCompleteChore,
      ...sentences.BeaconCompleteChoreByPerson,
    ].join('\n');
    expect(choreText).not.toMatch(/check off|uncheck/i);
  });

  it('covers check off and uncheck with the same todo outcome as the wall', () => {
    expect(sentences.BeaconCheckOffItem).toEqual(['[please] check off [the] {item}']);
    expect(sentences.BeaconUncheckItem).toEqual(['[please] uncheck [the] {item}']);

    for (const phrase of concretePhrases(sentences.BeaconCheckOffItem[0])) {
      expect(parseIntent(phrase), phrase).toMatchObject({
        name: 'complete_item',
        service: 'update_item',
        data: { item: 'milk', status: 'completed' },
      });
    }
    for (const phrase of concretePhrases(sentences.BeaconUncheckItem[0])) {
      expect(parseIntent(phrase), phrase).toMatchObject({
        name: 'uncheck_item',
        service: 'update_item',
        data: { item: 'milk', status: 'needs_action' },
      });
    }

    const blocks = intentBlocks(intentFiles.primary);
    expect(blocks.BeaconCheckOffItem).toContain('service: todo.update_item');
    expect(blocks.BeaconCheckOffItem).toMatch(/status: completed\b/);
    expect(blocks.BeaconUncheckItem).toContain('service: todo.update_item');
    expect(blocks.BeaconUncheckItem).toMatch(/status: needs_action\b/);
    expect(blocks.BeaconCompleteChore).toContain('rest_command.beacon_complete_chore');
    expect(blocks.BeaconCompleteChore).not.toMatch(/check off|uncheck/i);
    expect(blocks.BeaconCompleteChoreByPerson).not.toMatch(/check off|uncheck/i);
  });

  it('parses shared Assist sentences the same way as the wall', () => {
    for (const [intent, expected] of Object.entries(WALL_INTENT)) {
      expect(sentences[intent]?.length, intent).toBeGreaterThan(0);
      for (const template of sentences[intent]) {
        for (const phrase of concretePhrases(template)) {
          expect(parseIntent(phrase)?.name, `${intent}: ${phrase}`).toBe(expected);
        }
      }
    }
    for (const assistOnly of ['BeaconCalendarTomorrow', 'BeaconSetTimer', 'BeaconGroceryList']) {
      expect(sentences[assistOnly]?.length, assistOnly).toBeGreaterThan(0);
    }
  });
});

/**
 * Home Assistant renders intent_script speech with the sentence slots plus
 * `action_response` when the script stops and names a response_variable.
 * A `response_variable` on a service call stays inside the script. Reading
 * that name in speech raises UndefinedError (`'result' is undefined` for
 * BeaconCalendarToday). See intent_script helpers.async_handle.
 */
const JINJA_KEYWORDS = new Set([
  'if', 'elif', 'else', 'endif', 'for', 'endfor', 'set', 'endset',
  'in', 'and', 'or', 'not', 'is', 'true', 'false', 'none', 'as',
]);

function readVoiceRelative(relative: string): string {
  const direct = join(packageRoot, relative);
  const nested = join(packageRoot, 'beacon', relative);
  const parent = join(packageRoot, '..', relative);
  for (const candidate of [direct, nested, parent]) {
    if (existsSync(candidate)) return readFileSync(candidate, 'utf8');
  }
  throw new Error(`Could not find ${relative}`);
}

function sentenceSlots(yaml: string): Record<string, Set<string>> {
  const slots: Record<string, Set<string>> = {};
  let current: string | null = null;
  for (const line of yaml.split('\n')) {
    const intent = line.match(/^ {2}([A-Za-z][A-Za-z0-9_]*):\s*$/);
    if (intent) {
      current = intent[1];
      slots[current] = new Set();
      continue;
    }
    if (!current) continue;
    for (const match of line.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
      slots[current].add(match[1]);
    }
  }
  return slots;
}

function splitIntent(block: string): { action: string; speech: string } {
  const match = /\n  speech:\n/.exec(block);
  if (!match || match.index === undefined) return { action: block, speech: '' };
  return {
    action: block.slice(0, match.index),
    speech: block.slice(match.index + match[0].length),
  };
}

function definedScriptVariables(action: string): Set<string> {
  const names = new Set<string>();
  let previous = '';
  for (const line of action.split('\n')) {
    if (!line.trim()) continue;
    const response = line.match(/^\s*response_variable:\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/);
    if (response && !/^\s*- stop:/.test(previous)) names.add(response[1]);
    if (/^\s*- variables:\s*$/.test(previous)) {
      const key = line.match(/^\s+([A-Za-z_][A-Za-z0-9_]*):/);
      if (key) names.add(key[1]);
    }
    previous = line;
  }
  return names;
}

function returnedVariable(action: string): string | null {
  const matches = [...action.matchAll(/- stop:.*\n\s+response_variable:\s*([A-Za-z_][A-Za-z0-9_]*)/g)];
  return matches.length > 0 ? matches[matches.length - 1][1] : null;
}

function expressionReferences(expr: string): string[] {
  const source = expr.replace(/'[^']*'/g, ' ').replace(/"[^"]*"/g, ' ');
  const refs: string[] = [];
  let skipNextIdent = false;
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (char === '|') {
      skipNextIdent = true;
      index += 1;
      continue;
    }
    if (char === '.') {
      index += 1;
      const attribute = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(index));
      if (attribute) index += attribute[0].length;
      continue;
    }
    const ident = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(index));
    if (!ident) {
      index += 1;
      continue;
    }
    const name = ident[0];
    index += name.length;
    if (name === 'is') {
      const test = /^\s+(?:not\s+)?([A-Za-z_][A-Za-z0-9_]*)/.exec(source.slice(index));
      if (test) index += test[0].length;
      continue;
    }
    if (JINJA_KEYWORDS.has(name)) continue;
    if (skipNextIdent) {
      skipNextIdent = false;
      continue;
    }
    if (/^\s*\(/.test(source.slice(index)) || /^\s*=/.test(source.slice(index))) continue;
    refs.push(name);
  }
  return refs;
}

function speechScopeProblems(input: {
  action: string;
  speech: string;
  slots: Iterable<string>;
}): string[] {
  const problems: string[] = [];
  const scriptVariables = definedScriptVariables(input.action);
  const returned = returnedVariable(input.action);
  const slots = new Set(input.slots);
  if (returned && !scriptVariables.has(returned)) {
    problems.push(`stop returns '${returned}', which the script never sets`);
  }
  const assigned = new Set<string>();
  const tagRe = /\{\{-?\s*([\s\S]*?)\s*-?\}\}|\{%-?\s*([\s\S]*?)\s*-?%\}/g;
  for (const match of input.speech.matchAll(tagRe)) {
    const output = match[1];
    const statement = match[2];
    let expr = output;
    const bindAfter: string[] = [];
    if (statement !== undefined) {
      const setMatch = statement.match(/^set\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]*)$/);
      const forMatch = statement.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*)\s+in\s+([\s\S]*)$/);
      const ifMatch = statement.match(/^(?:if|elif)\s+([\s\S]*)$/);
      if (setMatch) {
        expr = setMatch[2];
        bindAfter.push(setMatch[1]);
      } else if (forMatch) {
        expr = forMatch[2];
        for (const name of forMatch[1].split(',')) bindAfter.push(name.trim());
      } else if (ifMatch) {
        expr = ifMatch[1];
      } else {
        continue;
      }
    }
    for (const name of expressionReferences(expr ?? '')) {
      if (assigned.has(name) || name === 'loop') continue;
      if (scriptVariables.has(name)) {
        problems.push(`speech reads '${name}', which exists only inside the script`);
        continue;
      }
      if (name === 'action_response') {
        if (!returned) {
          problems.push('speech reads action_response, but the script never stops with a response_variable');
        }
        continue;
      }
      if (!slots.has(name)) {
        problems.push(`speech reads '${name}', which is not a slot or action_response`);
      }
    }
    for (const name of bindAfter) assigned.add(name);
  }
  return problems;
}

const SPOKEN_SERVICE_RESPONSE: Record<string, { stop: string; reads: string }> = {
  BeaconCalendarToday: {
    stop: 'result',
    reads: "action_response['calendar.family']['events']",
  },
  BeaconCalendarTomorrow: {
    stop: 'result',
    reads: "action_response['calendar.family']['events']",
  },
  BeaconGroceryList: {
    stop: 'result',
    reads: "action_response['todo.grocery']['items']",
  },
  BeaconCompleteChore: {
    stop: 'beacon_chore',
    reads: 'action_response.content',
  },
  BeaconCompleteChoreByPerson: {
    stop: 'beacon_chore',
    reads: 'action_response.content',
  },
  BeaconChoreStatus: {
    stop: 'beacon_chores',
    reads: 'action_response.content',
  },
  BeaconChoreStatusByPerson: {
    stop: 'beacon_chores',
    reads: 'action_response.content',
  },
};

describe('Assist speech scope', () => {
  it('reproduces UndefinedError when speech reads a script response variable', () => {
    const problems = speechScopeProblems({
      action: [
        '- service: calendar.get_events',
        '  target:',
        '    entity_id: "calendar.family"',
        '  response_variable: result',
      ].join('\n'),
      speech: "{% set events = result['calendar.family']['events'] %}",
      slots: [],
    });
    expect(problems).toEqual([
      "speech reads 'result', which exists only inside the script",
    ]);
  });

  it('accepts the stop plus action_response pattern Assist actually renders', () => {
    const problems = speechScopeProblems({
      action: [
        '- service: calendar.get_events',
        '  response_variable: result',
        '- stop: ""',
        '  response_variable: result',
      ].join('\n'),
      speech: "{% set events = action_response['calendar.family']['events'] %}",
      slots: [],
    });
    expect(problems).toEqual([]);
  });

  it('keeps every intent speech name inside the slots Assist passes in', () => {
    const intentFiles = voiceYaml('intents');
    const blocks = intentBlocks(intentFiles.primary);
    const englishSlots = sentenceSlots(readVoiceRelative('custom_sentences/en/beacon.yaml'));
    const germanSlots = sentenceSlots(readVoiceRelative('custom_sentences/de/beacon.yaml'));
    const failures: string[] = [];
    for (const [name, block] of Object.entries(blocks)) {
      const { action, speech } = splitIntent(block);
      const slots = new Set<string>([
        ...(englishSlots[name] ?? []),
        ...(germanSlots[name] ?? []),
      ]);
      for (const problem of speechScopeProblems({ action, speech, slots })) {
        failures.push(`${name}: ${problem}`);
      }
      const expected = SPOKEN_SERVICE_RESPONSE[name];
      if (!expected) continue;
      const returned = returnedVariable(action);
      if (returned !== expected.stop) {
        failures.push(`${name}: stop returns '${returned ?? ''}', expected '${expected.stop}'`);
      }
      if (!speech.includes(expected.reads)) {
        failures.push(`${name}: speech does not read ${expected.reads}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('resolveTodoEntity', () => {
  const entities = [
    { entity_id: 'todo.grocery', attributes: { friendly_name: 'Grocery' } },
    { entity_id: 'todo.tasks', attributes: { friendly_name: 'Tasks' } },
  ];

  it('matches a grocery hint after stripping the word list', () => {
    expect(resolveTodoEntity(entities, 'grocery list')).toBe('todo.grocery');
    expect(resolveTodoEntity(entities, 'shopping')).toBeNull();
  });
});
