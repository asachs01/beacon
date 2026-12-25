import { exportBlobsForBackup, importBlobsFromBackup } from './blobs';
import { exportOnDeviceJsonState, importOnDeviceJsonState } from './store';

export const BACKUP_SCHEMA_VERSION = 1;
/** Soft cap for import validation (~25 MB of JSON text). */
export const BACKUP_MAX_BYTES = 25 * 1024 * 1024;

export interface OnDeviceBackup {
  schema_version: number;
  exported_at: string;
  mode: 'on-device';
  data: Record<string, unknown>;
  blobs?: Array<{
    id: string;
    kind: string;
    contentType: string;
    dataBase64: string;
    updatedAt: string;
  }>;
}

export async function createOnDeviceBackup(): Promise<OnDeviceBackup> {
  const data = await exportOnDeviceJsonState();
  const blobs = await exportBlobsForBackup();
  return {
    schema_version: BACKUP_SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    mode: 'on-device',
    data,
    blobs,
  };
}

export function backupToJsonString(backup: OnDeviceBackup): string {
  return JSON.stringify(backup, null, 2);
}

export function parseAndValidateBackup(raw: string): OnDeviceBackup {
  if (typeof raw !== 'string') throw new Error('invalid_backup');
  if (raw.length > BACKUP_MAX_BYTES) throw new Error('backup_too_large');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('invalid_json');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('invalid_backup');
  }
  const row = parsed as Record<string, unknown>;
  if (row.schema_version !== BACKUP_SCHEMA_VERSION) throw new Error('unsupported_schema');
  if (row.mode !== 'on-device') throw new Error('invalid_backup');
  if (!row.data || typeof row.data !== 'object' || Array.isArray(row.data)) {
    throw new Error('invalid_backup');
  }
  const blobs = row.blobs;
  if (blobs !== undefined && !Array.isArray(blobs)) throw new Error('invalid_backup');
  return {
    schema_version: BACKUP_SCHEMA_VERSION,
    exported_at: typeof row.exported_at === 'string' ? row.exported_at : new Date().toISOString(),
    mode: 'on-device',
    data: row.data as Record<string, unknown>,
    blobs: Array.isArray(blobs) ? blobs as OnDeviceBackup['blobs'] : [],
  };
}

export async function restoreOnDeviceBackup(backup: OnDeviceBackup): Promise<void> {
  await importOnDeviceJsonState(backup.data);
  if (backup.blobs?.length) {
    await importBlobsFromBackup(backup.blobs);
  }
}
