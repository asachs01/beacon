import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enterOnDeviceMode, exitOnDeviceMode } from './mode';
import {
  backupFilename,
  cleanupStaleShareExports,
  exportOnDeviceBackupFile,
  importOnDeviceBackupFile,
  pickBackupFile,
  shareExportFilename,
} from './backup-io';
import { createOnDeviceBackup, backupToJsonString } from './backup';
import { ON_DEVICE_JSON_KEYS } from './store';

const cap = vi.hoisted(() => ({ native: false }));
const fsMock = vi.hoisted(() => ({
  files: [] as string[],
  writeFile: vi.fn(),
  deleteFile: vi.fn(),
  readdir: vi.fn(),
}));
const shareMock = vi.hoisted(() => ({
  share: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => cap.native,
    getPlatform: () => (cap.native ? 'android' : 'web'),
  },
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    writeFile: (...args: unknown[]) => fsMock.writeFile(...args),
    deleteFile: (...args: unknown[]) => fsMock.deleteFile(...args),
    readdir: (...args: unknown[]) => fsMock.readdir(...args),
  },
}));

vi.mock('@capacitor/share', () => ({
  Share: {
    share: (...args: unknown[]) => shareMock.share(...args),
  },
}));

describe('backup-io', () => {
  beforeEach(() => {
    localStorage.clear();
    enterOnDeviceMode();
    cap.native = false;
    fsMock.files = [];
    fsMock.writeFile.mockReset();
    fsMock.deleteFile.mockReset();
    fsMock.readdir.mockReset();
    shareMock.share.mockReset();
    fsMock.writeFile.mockImplementation(async ({ path }: { path: string }) => {
      fsMock.files.push(path);
      return { uri: `file:///cache/${path}` };
    });
    fsMock.deleteFile.mockImplementation(async ({ path }: { path: string }) => {
      fsMock.files = fsMock.files.filter((name) => name !== path);
    });
    fsMock.readdir.mockImplementation(async () => ({
      files: fsMock.files.map((name) => ({ name })),
    }));
    shareMock.share.mockResolvedValue({ activityType: 'ok' });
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

  it('keeps the native share file after Share.share settles', async () => {
    cap.native = true;
    const result = await exportOnDeviceBackupFile();
    expect(result.ok).toBe(true);
    expect(result.ok && result.method).toBe('share');
    expect(shareMock.share).toHaveBeenCalledTimes(1);
    expect(fsMock.deleteFile).not.toHaveBeenCalled();
    expect(fsMock.files).toHaveLength(1);
  });

  it('cleans stale share exports on the next export, not immediately', async () => {
    cap.native = true;
    fsMock.files = ['beacon-on-device-backup-old.json'];
    await exportOnDeviceBackupFile();
    expect(fsMock.deleteFile).toHaveBeenCalledWith(expect.objectContaining({
      path: 'beacon-on-device-backup-old.json',
    }));
    expect(fsMock.files.some((name) => name === 'beacon-on-device-backup-old.json')).toBe(false);
    expect(fsMock.files).toHaveLength(1);
    expect(fsMock.files[0]).toMatch(/^beacon-on-device-backup-/);
    await cleanupStaleShareExports();
    expect(fsMock.files).toHaveLength(0);
  });

  it('honors a late file-input change after focus returns', async () => {
    vi.useFakeTimers();
    let input: HTMLInputElement | null = null;
    const create = document.createElement.bind(document);
    const createSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      const el = create(tag, options);
      if (tag === 'input') input = el as HTMLInputElement;
      return el;
    });
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    try {
      const pending = pickBackupFile(2500, 15_000);
      expect(input).toBeTruthy();
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(800);
      const file = new File(['{}'], 'late.json', { type: 'application/json' });
      Object.defineProperty(input!, 'files', { value: [file] });
      input!.dispatchEvent(new Event('change'));
      await expect(pending).resolves.toBe(file);
    } finally {
      click.mockRestore();
      createSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('honors a change that arrives after the focus grace window', async () => {
    vi.useFakeTimers();
    let input: HTMLInputElement | null = null;
    const create = document.createElement.bind(document);
    const createSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      const el = create(tag, options);
      if (tag === 'input') input = el as HTMLInputElement;
      return el;
    });
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    try {
      const pending = pickBackupFile(2500, 15_000);
      expect(input).toBeTruthy();
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(2500);
      const file = new File(['{}'], 'webview-late.json', { type: 'application/json' });
      Object.defineProperty(input!, 'files', { value: [file] });
      input!.dispatchEvent(new Event('change'));
      await expect(pending).resolves.toBe(file);
    } finally {
      click.mockRestore();
      createSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('cancels the picker only after the late-change window with no file', async () => {
    vi.useFakeTimers();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    try {
      const pending = pickBackupFile(2500, 15_000);
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(2500 + 15_000);
      await expect(pending).resolves.toBeNull();
    } finally {
      click.mockRestore();
      vi.useRealTimers();
    }
  });

  it('names native share files uniquely so the next export does not overwrite a live read', () => {
    expect(shareExportFilename(new Date('2026-12-30T12:34:56.789Z'))).toBe(
      'beacon-on-device-backup-2026-12-30T12-34-56-789Z.json',
    );
  });
});
