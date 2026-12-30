/**
 * Deliver / pick on-device JSON backups.
 * Native Android/iOS: Filesystem write + Share sheet (no <a download>).
 * Web: blob download / file input.
 */

import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  backupToJsonString,
  createOnDeviceBackup,
  parseAndValidateBackup,
  restoreOnDeviceBackup,
  type OnDeviceBackup,
} from './backup';

export type BackupExportResult =
  | { ok: true; method: 'share' | 'download'; filename: string }
  | { ok: false; error: 'export_failed' | 'share_cancelled' };

export type BackupImportResult =
  | { ok: true }
  | { ok: false; error: 'import_failed' | 'backup_too_large' | 'unsupported_schema' | 'cancelled' };

const SHARE_EXPORT_PREFIX = 'beacon-on-device-backup-';
/** How long a focus return waits for a slow WebView `change` before looking again. */
export const PICK_CANCEL_GRACE_MS = 2500;
/**
 * Extra wait after the focus grace. WebViews can deliver `change` well after
 * the window refocuses; a file that arrives in this window is still imported.
 */
export const PICK_LATE_CHANGE_MS = 15_000;

function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function backupFilename(now = new Date()): string {
  return `beacon-on-device-backup-${now.toISOString().slice(0, 10)}.json`;
}

/** Unique cache name so the next export cannot overwrite a file a receiver is still reading. */
export function shareExportFilename(now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  return `${SHARE_EXPORT_PREFIX}${stamp}.json`;
}

function listingName(entry: string | { name?: string }): string {
  return typeof entry === 'string' ? entry : (entry.name ?? '');
}

/**
 * Delete previous share exports. Called at the start of the next export so
 * Android can keep serving the file after Share.share() resolves.
 */
export async function cleanupStaleShareExports(): Promise<void> {
  try {
    const listing = await Filesystem.readdir({ path: '', directory: Directory.Cache });
    const files = listing.files ?? [];
    await Promise.all(files.map(async (entry) => {
      const name = listingName(entry);
      if (!name.startsWith(SHARE_EXPORT_PREFIX) || !name.endsWith('.json')) return;
      try {
        await Filesystem.deleteFile({ path: name, directory: Directory.Cache });
      } catch {
        /* best-effort */
      }
    }));
  } catch {
    /* Cache listing is unavailable on some shells. */
  }
}

async function exportViaShare(json: string): Promise<BackupExportResult> {
  await cleanupStaleShareExports();
  const filename = shareExportFilename();
  const written = await Filesystem.writeFile({
    path: filename,
    data: json,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });
  try {
    await Share.share({
      title: filename,
      files: [written.uri],
      dialogTitle: filename,
    });
    return { ok: true, method: 'share', filename };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // User dismissed the sheet — not a success, not a hard failure message.
    if (/cancel|dismiss|abort/i.test(message)) {
      return { ok: false, error: 'share_cancelled' };
    }
    throw err;
  }
}

function exportViaDownload(json: string, filename: string): BackupExportResult {
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { ok: true, method: 'download', filename };
}

/** Build and deliver a backup. Success only when the file was shared/downloaded. */
export async function exportOnDeviceBackupFile(): Promise<BackupExportResult> {
  try {
    const backup = await createOnDeviceBackup();
    const json = backupToJsonString(backup);
    const filename = backupFilename();
    if (isNativePlatform()) {
      return await exportViaShare(json);
    }
    return exportViaDownload(json, filename);
  } catch {
    return { ok: false, error: 'export_failed' };
  }
}

/**
 * Open the system file picker. A real `change` with a file is always honored,
 * including after the window refocuses. Cancel only when no file arrives.
 */
export function pickBackupFile(
  graceMs = PICK_CANCEL_GRACE_MS,
  lateMs = PICK_LATE_CHANGE_MS,
): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json,text/json';
    input.style.display = 'none';
    document.body.appendChild(input);

    let settled = false;
    let timer: number | undefined;

    const cleanup = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
      input.removeEventListener('cancel', onCancel);
      input.remove();
    };

    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(file);
    };

    const selectedFile = (): File | null => input.files?.[0] ?? null;

    const onChange = () => {
      const file = selectedFile();
      if (file) finish(file);
    };
    input.addEventListener('change', onChange);

    const waitForLateChange = (delayMs: number, then: () => void) => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(then, delayMs);
    };

    const onCancel = () => {
      const file = selectedFile();
      if (file) {
        finish(file);
        return;
      }
      // Some WebViews fire cancel before the change event. Keep the input
      // alive so a late selection is still imported.
      waitForLateChange(lateMs, () => {
        finish(selectedFile());
      });
    };
    input.addEventListener('cancel', onCancel);

    const onFocus = () => {
      window.removeEventListener('focus', onFocus);
      waitForLateChange(graceMs, () => {
        const early = selectedFile();
        if (early) {
          finish(early);
          return;
        }
        waitForLateChange(lateMs, () => {
          finish(selectedFile());
        });
      });
    };
    window.addEventListener('focus', onFocus);
    input.click();
  });
}

export async function importOnDeviceBackupFile(
  file?: File | null,
): Promise<BackupImportResult> {
  try {
    const picked = file === undefined ? await pickBackupFile() : file;
    if (!picked) return { ok: false, error: 'cancelled' };
    if (picked.size > 25 * 1024 * 1024) return { ok: false, error: 'backup_too_large' };
    const text = await picked.text();
    const backup: OnDeviceBackup = parseAndValidateBackup(text);
    await restoreOnDeviceBackup(backup);
    return { ok: true };
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'backup_too_large') return { ok: false, error: 'backup_too_large' };
    if (code === 'unsupported_schema') return { ok: false, error: 'unsupported_schema' };
    return { ok: false, error: 'import_failed' };
  }
}
