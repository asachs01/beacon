/**
 * OneDrive photo folder. Graph lists the folder; image bytes are downloaded
 * and stored on the device. Nested folders are not included.
 */

import { getValidAccessToken } from '../calendar-sources/direct/oauth';
import {
  assertMicrosoftGraphUrl,
  assertMicrosoftPhotoUrl,
  microsoftPhotoRedirectHeaders,
} from '../calendar-sources/direct/hosts';
import { requestAllowlisted, requestAllowlistedBytes } from '../calendar-sources/direct/http';
import { addScreensaverPhotoBytes, listScreensaverPhotoIds, removeScreensaverPhoto } from '../on-device/blobs';
import { isImageMime, MAX_ON_DEVICE_PHOTOS, MAX_PHOTO_BYTES } from './limits';
import { loadOnDevicePhotoSettings, saveOnDevicePhotoSettings } from './settings';

const GRAPH = 'https://graph.microsoft.com/v1.0';
/** Prefer this custom thumbnail when the original exceeds the on-device size cap. */
const THUMB_SIZE = 'c2048x2048';

export interface OneDriveEntry {
  id: string;
  name: string;
  folder: boolean;
  mimeType?: string;
  size?: number;
}

/**
 * Bearer-authenticated Graph JSON only. nextLink and redirects must stay on
 * graph.microsoft.com — never replay the token onto a SharePoint / OneDrive CDN.
 */
async function graphJson(url: string, token: string): Promise<Record<string, unknown>> {
  const res = await requestAllowlisted(
    { url, method: 'GET', headers: { Authorization: `Bearer ${token}` } },
    assertMicrosoftGraphUrl,
  );
  if (res.status === 401 || res.status === 403) throw new Error('oauth_reconnect_required');
  if (res.status < 200 || res.status >= 300) throw new Error('onedrive_list_failed');
  try {
    return JSON.parse(res.data) as Record<string, unknown>;
  } catch {
    throw new Error('onedrive_list_failed');
  }
}

async function downloadBytes(url: string, token: string): Promise<ArrayBuffer | null> {
  const file = await requestAllowlistedBytes(
    { url, method: 'GET', headers: { Authorization: `Bearer ${token}` } },
    assertMicrosoftPhotoUrl,
    microsoftPhotoRedirectHeaders,
  );
  if (file.status < 200 || file.status >= 300) return null;
  if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_PHOTO_BYTES) return null;
  return file.bytes;
}

/**
 * Prefer the original when metadata says it fits. Oversized originals use a
 * Graph thumbnail instead of skipping the photo.
 */
export async function downloadOneDriveImage(
  item: Pick<OneDriveEntry, 'id' | 'size'>,
  token: string,
): Promise<ArrayBuffer | null> {
  const knownSize = typeof item.size === 'number' && item.size > 0 ? item.size : null;
  if (knownSize === null || knownSize <= MAX_PHOTO_BYTES) {
    const original = await downloadBytes(
      `${GRAPH}/me/drive/items/${encodeURIComponent(item.id)}/content`,
      token,
    );
    if (original) return original;
    if (knownSize !== null && knownSize <= MAX_PHOTO_BYTES) return null;
  }
  return downloadBytes(
    `${GRAPH}/me/drive/items/${encodeURIComponent(item.id)}/thumbnails/0/${THUMB_SIZE}/content`,
    token,
  );
}

export async function listOneDriveChildren(folderId?: string): Promise<OneDriveEntry[]> {
  const token = await getValidAccessToken('microsoft-photos');
  const start = folderId
    ? `${GRAPH}/me/drive/items/${encodeURIComponent(folderId)}/children?$top=200&$select=id,name,folder,file,size`
    : `${GRAPH}/me/drive/root/children?$top=200&$select=id,name,folder,file,size`;
  const out: OneDriveEntry[] = [];
  let url: string | null = start;
  while (url && out.length < 400) {
    assertMicrosoftGraphUrl(url);
    const page = await graphJson(url, token);
    const rows = Array.isArray(page.value) ? page.value : [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const item = row as Record<string, unknown>;
      if (typeof item.id !== 'string' || typeof item.name !== 'string') continue;
      const file = item.file && typeof item.file === 'object' ? item.file as Record<string, unknown> : null;
      out.push({
        id: item.id,
        name: item.name,
        folder: !!item.folder,
        mimeType: file && typeof file.mimeType === 'string' ? file.mimeType : undefined,
        size: typeof item.size === 'number' ? item.size : undefined,
      });
    }
    const next = typeof page['@odata.nextLink'] === 'string' ? page['@odata.nextLink'] as string : null;
    // Reject a nextLink that left Graph before following it with the bearer token.
    if (next) assertMicrosoftGraphUrl(next);
    url = next;
  }
  return out;
}

export async function refreshOneDriveFolder(folderId: string, folderName: string): Promise<number> {
  const token = await getValidAccessToken('microsoft-photos');
  const children = await listOneDriveChildren(folderId);
  const images = children.filter((item) => !item.folder && isImageMime(item.mimeType));
  const settings = await loadOnDevicePhotoSettings();
  const existing = await listScreensaverPhotoIds();
  const kept = existing.filter((id) => !settings.onedrive.blobIds.includes(id)).length;
  const room = Math.max(0, MAX_ON_DEVICE_PHOTOS - kept);
  const downloaded: string[] = [];
  for (const image of images.slice(0, room)) {
    const bytes = await downloadOneDriveImage(image, token);
    if (!bytes) continue;
    downloaded.push(await addScreensaverPhotoBytes(bytes, image.mimeType || 'image/jpeg'));
  }
  for (const id of settings.onedrive.blobIds) {
    if (!downloaded.includes(id)) await removeScreensaverPhoto(id);
  }
  await saveOnDevicePhotoSettings({
    ...settings,
    onedrive: {
      connected: true,
      folderId,
      folderName,
      blobIds: downloaded,
      lastRefresh: new Date().toISOString(),
    },
  });
  return downloaded.length;
}

export async function clearOneDrivePhotoBlobs(): Promise<void> {
  const settings = await loadOnDevicePhotoSettings();
  for (const id of settings.onedrive.blobIds) await removeScreensaverPhoto(id);
  await saveOnDevicePhotoSettings({
    ...settings,
    onedrive: { connected: false, folderId: '', folderName: '', blobIds: [], lastRefresh: null },
  });
}
