'use strict';

/**
 * Voice replies when Home Assistant is not configured.
 *
 * "Add X to the shopping list" still works: it goes to Beacon's built-in
 * lists, in the JSON files src/hooks/useLocalTasks.ts reads through
 * /beacon-data. Everything else that needs Home Assistant says so.
 */

const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');
const { atomicWriteJson } = require('./family-pins.cjs');

const TASKS_FILE = 'beacon-local-tasks.json';
const SHOPPING_LIST = { id: 'beacon-shopping', name: 'Shopping List' };
const TODO_LIST = { id: 'beacon-todo', name: 'To-Do list' };

const NEEDS_HA = {
  calendar: 'Connect Home Assistant to hear today\'s calendar.',
  weather: 'Connect Home Assistant to hear the weather.',
  complete_item: 'Connect Home Assistant to check off list items this way. You can also tap the item in Lists.',
  uncheck_item: 'Connect Home Assistant to uncheck list items this way. You can also tap the item in Lists.',
};
const NEEDS_HA_MEDIA = 'Connect Home Assistant to control music.';
const NEEDS_HA_DEFAULT = 'Connect Home Assistant to use this command.';

/** The built-in list a spoken name means, or null. The Lists screens show only these two. */
function resolveBuiltInList(hint) {
  const wanted = String(hint || '').toLowerCase();
  if (/\b(?:shopping|grocer(?:y|ies))\b/.test(wanted)) return SHOPPING_LIST;
  if (/\b(?:to[\s-]?dos?|tasks?)\b/.test(wanted)) return TODO_LIST;
  return null;
}

async function readTasks(file) {
  try {
    const parsed = JSON.parse(await fsp.readFile(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

// Two commands at once must not both read the file before either writes it.
let writes = Promise.resolve();

function addBuiltInListItem(dataDir, listId, summary, now = new Date()) {
  const run = writes.then(async () => {
    const file = path.join(dataDir, TASKS_FILE);
    const tasks = await readTasks(file);
    const task = {
      id: `local-${now.getTime()}-${crypto.randomBytes(3).toString('hex')}`,
      summary,
      status: 'needs_action',
      listId,
      createdAt: now.toISOString(),
    };
    await atomicWriteJson(file, [...tasks, task]);
    return task;
  });
  writes = run.catch(() => {});
  return run;
}

/**
 * Body for POST /beacon-action/voice. `intent` is one that would otherwise
 * call Home Assistant. `list_id` tells the wall to reload its built-in lists.
 */
async function voiceReplyWithoutHa(intent, { dataDir, log = () => {} }) {
  if (intent.name === 'add_item') {
    const list = resolveBuiltInList(intent.entityHint);
    if (!list) {
      return {
        response: `I couldn't find a list called ${intent.entityHint}. Try the shopping list or the to-do list.`,
        action: 'add_item',
        success: false,
      };
    }
    try {
      await addBuiltInListItem(dataDir, list.id, intent.data.item);
    } catch (err) {
      log(`[beacon] could not save to ${TASKS_FILE}: ${err.message}`);
      return {
        response: `Couldn't save ${intent.data.item}. Please try again.`,
        action: 'add_item',
        success: false,
      };
    }
    return {
      response: `Added ${intent.data.item} to the ${list.name}.`,
      action: 'add_item',
      list_id: list.id,
      success: true,
    };
  }

  const action = intent.fetch || intent.name;
  return {
    response: NEEDS_HA[action]
      || (intent.domain === 'media_player' ? NEEDS_HA_MEDIA : NEEDS_HA_DEFAULT),
    action,
    code: 'ha_not_configured',
    success: false,
  };
}

module.exports = {
  TASKS_FILE,
  addBuiltInListItem,
  resolveBuiltInList,
  voiceReplyWithoutHa,
};
