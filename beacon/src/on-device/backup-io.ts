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

async function exportViaShare(json: string, filename: string): Promise<BackupExportResult> {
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
  } finally {
    try {
      await Filesystem.deleteFile({ path: filename, directory: Directory.Cache });
    } catch {
      /* best-effort cleanup */
    }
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
      return await exportViaShare(json, filename);
    }
    return exportViaDownload(json, filename);
  } catch {
    return { ok: false, error: 'export_failed' };
  }
}

function pickBackupFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json,text/json';
    input.onchange = () => {
      resolve(input.files?.[0] ?? null);
    };
    // iOS/Android WebViews fire cancel without onchange — treat as cancel after blur.
    const onFocus = () => {
      window.removeEventListener('focus', onFocus);
      window.setTimeout(() => {
        if (!input.files?.length) resolve(null);
      }, 500);
    };
    window.addEventListener('focus', onFocus, { once: true });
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
