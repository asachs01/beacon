import { saveOnDeviceData } from './store';

const LISTS_KEY = 'beacon-local-task-lists';
const TASKS_KEY = 'beacon-local-tasks';
const EVENTS_KEY = 'beacon-local-events';
const SETTINGS_KEY = 'beacon-settings';

const DEFAULT_LISTS = [
  { id: 'beacon-shopping', name: 'Grocery' },
  { id: 'beacon-todo', name: 'To-Do' },
];

/**
 * First-launch defaults for on-device mode. Does not overwrite existing lists
 * or events. Ensures Grocery + To-Do lists exist and settings have a sensible
 * default grocery list id.
 */
export async function seedOnDeviceDefaults(): Promise<void> {
  const existingLists = (() => {
    try {
      const raw = localStorage.getItem(LISTS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  })();

  if (!existingLists || existingLists.length === 0) {
    await saveOnDeviceData(LISTS_KEY, DEFAULT_LISTS);
  }

  if (localStorage.getItem(TASKS_KEY) === null) {
    await saveOnDeviceData(TASKS_KEY, []);
  }

  if (localStorage.getItem(EVENTS_KEY) === null) {
    await saveOnDeviceData(EVENTS_KEY, []);
  }

  // Patch settings default grocery list when missing / empty
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const settings = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    if (!settings.defaultGroceryList) {
      settings.defaultGroceryList = 'beacon-shopping';
      settings.voiceButton = false;
      settings.magicImportUseHaAgent = false;
      await saveOnDeviceData(SETTINGS_KEY, settings);
    }
  } catch {
    await saveOnDeviceData(SETTINGS_KEY, {
      defaultGroceryList: 'beacon-shopping',
      voiceButton: false,
      magicImportUseHaAgent: false,
    });
  }
}
