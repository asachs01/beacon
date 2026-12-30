import {
  arrayBufferToDataUrl,
  dataUrlToArrayBuffer,
  idbDeleteBlob,
  idbGetBlob,
  idbListBlobs,
  idbPutBlob,
  newBlobId,
  type OnDeviceBlobKind,
} from './idb';
import { loadOnDeviceData, saveOnDeviceData } from './store';

const SCREENSAVER_INDEX_KEY = 'beacon-on-device-screensaver-index';

export async function storeOnDeviceBlob(
  dataUrl: string,
  kind: OnDeviceBlobKind,
  existingId?: string,
): Promise<string> {
  const parsed = dataUrlToArrayBuffer(dataUrl);
  if (!parsed) throw new Error('image');
  const id = existingId && /^[a-f0-9]{16}$/.test(existingId) ? existingId : newBlobId();
  await idbPutBlob({
    id,
    kind,
    contentType: parsed.contentType,
    data: parsed.data,
    updatedAt: new Date().toISOString(),
  });
  return id;
}

export async function readOnDeviceBlobDataUrl(id: string): Promise<string | null> {
  const blob = await idbGetBlob(id);
  if (!blob) return null;
  return arrayBufferToDataUrl(blob.contentType, blob.data);
}

export async function deleteOnDeviceBlob(id: string): Promise<void> {
  await idbDeleteBlob(id);
}

export async function listScreensaverPhotoIds(): Promise<string[]> {
  const index = await loadOnDeviceData<string[]>(SCREENSAVER_INDEX_KEY, []);
  return Array.isArray(index) ? index.filter((id) => /^[a-f0-9]{16}$/.test(id)) : [];
}

export async function addScreensaverPhoto(dataUrl: string): Promise<string> {
  const id = await storeOnDeviceBlob(dataUrl, 'screensaver');
  const ids = await listScreensaverPhotoIds();
  ids.push(id);
  await saveOnDeviceData(SCREENSAVER_INDEX_KEY, ids);
  return id;
}

export async function addScreensaverPhotoBytes(bytes: ArrayBuffer, contentType: string): Promise<string> {
  const type = contentType.startsWith('image/') ? contentType : 'image/jpeg';
  const id = newBlobId();
  await idbPutBlob({
    id,
    kind: 'screensaver',
    contentType: type,
    data: bytes,
    updatedAt: new Date().toISOString(),
  });
  const ids = await listScreensaverPhotoIds();
  ids.push(id);
  await saveOnDeviceData(SCREENSAVER_INDEX_KEY, ids);
  return id;
}

export async function removeScreensaverPhoto(id: string): Promise<void> {
  const ids = (await listScreensaverPhotoIds()).filter((x) => x !== id);
  await saveOnDeviceData(SCREENSAVER_INDEX_KEY, ids);
  await deleteOnDeviceBlob(id);
}

export async function listScreensaverPhotoDataUrls(): Promise<Array<{ id: string; url: string }>> {
  const ids = await listScreensaverPhotoIds();
  const out: Array<{ id: string; url: string }> = [];
  for (const id of ids) {
    const url = await readOnDeviceBlobDataUrl(id);
    if (url) out.push({ id, url });
  }
  return out;
}

export async function exportBlobsForBackup(): Promise<Array<{
  id: string;
  kind: OnDeviceBlobKind;
  contentType: string;
  dataBase64: string;
  updatedAt: string;
}>> {
  let blobs: Awaited<ReturnType<typeof idbListBlobs>> = [];
  try {
    blobs = await idbListBlobs();
  } catch {
    return [];
  }
  return blobs.map((b) => {
    const bytes = new Uint8Array(b.data);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return {
      id: b.id,
      kind: b.kind,
      contentType: b.contentType,
      dataBase64: btoa(binary),
      updatedAt: b.updatedAt,
    };
  });
}

/** Only raster image MIME types — never SVG/HTML that could break CSS url("data:…"). */
export const ON_DEVICE_BLOB_CONTENT_TYPE = /^image\/(jpeg|png|webp|gif)$/;

export function isAllowedOnDeviceBlobContentType(contentType: string | undefined): boolean {
  return typeof contentType === 'string' && ON_DEVICE_BLOB_CONTENT_TYPE.test(contentType);
}

export async function importBlobsFromBackup(
  rows: Array<{
    id?: string;
    kind?: string;
    contentType?: string;
    dataBase64?: string;
    updatedAt?: string;
  }>,
): Promise<void> {
  for (const row of rows) {
    if (!row.id || !row.dataBase64 || !row.contentType) continue;
    if (!/^[a-f0-9]{16}$/.test(row.id)) continue;
    if (!isAllowedOnDeviceBlobContentType(row.contentType)) continue;
    const kind = (row.kind === 'kid-photo' || row.kind === 'background' || row.kind === 'screensaver' || row.kind === 'generic')
      ? row.kind
      : 'generic';
    try {
      const binary = atob(row.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      await idbPutBlob({
        id: row.id,
        kind,
        contentType: row.contentType,
        data: bytes.buffer,
        updatedAt: row.updatedAt || new Date().toISOString(),
      });
    } catch {
      /* skip bad row */
    }
  }
}
