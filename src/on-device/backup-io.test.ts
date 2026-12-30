import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enterOnDeviceMode, exitOnDeviceMode } from './mode';
import { backupFilename, exportOnDeviceBackupFile, importOnDeviceBackupFile } from './backup-io';
import { createOnDeviceBackup, backupToJsonString } from './backup';
import { ON_DEVICE_JSON_KEYS } from './store';

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => false,
    getPlatform: () => 'web',
  },
}));

describe('backup-io', () => {
  beforeEach(() => {
    localStorage.clear();
    enterOnDeviceMode();
  });

  afterEach(() => {
    exitOnDeviceMode();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('names backup files with an ISO date prefix', () => {
    expect(backupFilename(new Date('2026-12-30T12:00:00.000Z'))).toBe(
      'beacon-on-device-backup-2026-12-30.json',
    );
  });

  it('includes countdown events and dashboard layout keys in the backup catalog', () => {
    expect(ON_DEVICE_JSON_KEYS).toContain('beacon-countdown-events');
    expect(ON_DEVICE_JSON_KEYS).toContain('beacon-dashboard-layout');
    expect(ON_DEVICE_JSON_KEYS).toContain('beacon-on-device-pin-vault');
  });

  it('reports success only after a web download click', async () => {
    const click = vi.fn();
    const append = vi.spyOn(document.body, 'appendChild').mockImplementation((node) => node);
    const remove = vi.spyOn(HTMLAnchorElement.prototype, 'remove').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(click);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const result = await exportOnDeviceBackupFile();
    expect(result).toEqual(expect.objectContaining({ ok: true, method: 'download' }));
    expect(click).toHaveBeenCalledTimes(1);

    append.mockRestore();
    remove.mockRestore();
  });

  it('imports a previously exported backup file', async () => {
    localStorage.setItem('beacon-countdown-events', JSON.stringify([{ id: 'c1', title: 'Trip', date: '2027-01-01' }]));
    localStorage.setItem('beacon-dashboard-layout', JSON.stringify({ version: 1, cards: [] }));
    const backup = await createOnDeviceBackup();
    const file = new File([backupToJsonString(backup)], 'backup.json', { type: 'application/json' });

    localStorage.clear();
    enterOnDeviceMode();
    const result = await importOnDeviceBackupFile(file);
    expect(result).toEqual({ ok: true });
    expect(JSON.parse(localStorage.getItem('beacon-countdown-events')!)).toEqual([
      { id: 'c1', title: 'Trip', date: '2027-01-01' },
    ]);
    expect(JSON.parse(localStorage.getItem('beacon-dashboard-layout')!)).toEqual({
      version: 1,
      cards: [],
    });
  });

  it('does not claim success when the picked file is cancelled', async () => {
    expect(await importOnDeviceBackupFile(null)).toEqual({ ok: false, error: 'cancelled' });
  });
});
