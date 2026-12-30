import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { enterOnDeviceMode, exitOnDeviceMode, ON_DEVICE_FLAG } from './mode';
import {
  exportOnDeviceJsonState,
  importOnDeviceJsonState,
  loadOnDeviceData,
  loadOnDeviceSync,
  saveOnDeviceData,
} from './store';
import {
  backupToJsonString,
  createOnDeviceBackup,
  parseAndValidateBackup,
  restoreOnDeviceBackup,
} from './backup';
import { seedOnDeviceDefaults } from './seed';

describe('on-device store and backup', () => {
  beforeEach(() => {
    localStorage.clear();
    enterOnDeviceMode();
  });

  afterEach(() => {
    exitOnDeviceMode();
    localStorage.clear();
  });

  it('persists structured JSON keys in localStorage', async () => {
    await saveOnDeviceData('beacon-local-events', [
      { id: '1', title: 'Dentist', start: '2026-06-01', end: '2026-06-02', allDay: true },
    ]);
    expect(loadOnDeviceSync('beacon-local-events', [])).toHaveLength(1);
    const loaded = await loadOnDeviceData('beacon-local-events', []);
    expect(loaded[0].title).toBe('Dentist');
  });

  it('seeds Grocery and To-Do lists on first launch', async () => {
    await seedOnDeviceDefaults();
    const lists = loadOnDeviceSync<Array<{ id: string; name: string }>>('beacon-local-task-lists', []);
    expect(lists.map((l) => l.name).sort()).toEqual(['Grocery', 'To-Do']);
    expect(localStorage.getItem(ON_DEVICE_FLAG)).toBe('1');
  });

  it('round-trips JSON export/import', async () => {
    await saveOnDeviceData('beacon_family_members', [{ id: 'a', name: 'Ada' }]);
    await saveOnDeviceData('beacon-local-tasks', [{ id: 't1', summary: 'Milk', listId: 'beacon-shopping' }]);
    const state = await exportOnDeviceJsonState();
    expect(state.beacon_family_members).toEqual([{ id: 'a', name: 'Ada' }]);

    localStorage.clear();
    enterOnDeviceMode();
    await importOnDeviceJsonState(state);
    expect(await loadOnDeviceData('beacon_family_members', [])).toEqual([{ id: 'a', name: 'Ada' }]);
    expect(await loadOnDeviceData('beacon-local-tasks', [])).toEqual([
      { id: 't1', summary: 'Milk', listId: 'beacon-shopping' },
    ]);
  });

  it('validates backup schema and size', async () => {
    await saveOnDeviceData('beacon-settings', { familyName: 'Rivera' });
    const backup = await createOnDeviceBackup();
    const raw = backupToJsonString(backup);
    const parsed = parseAndValidateBackup(raw);
    expect(parsed.schema_version).toBe(1);
    expect(parsed.data['beacon-settings']).toEqual({ familyName: 'Rivera' });

    expect(() => parseAndValidateBackup('{')).toThrow('invalid_json');
    expect(() => parseAndValidateBackup(JSON.stringify({ schema_version: 99, mode: 'on-device', data: {} })))
      .toThrow('unsupported_schema');

    localStorage.clear();
    enterOnDeviceMode();
    await restoreOnDeviceBackup(parsed);
    expect(await loadOnDeviceData('beacon-settings', {})).toEqual({ familyName: 'Rivera' });
  });
});
