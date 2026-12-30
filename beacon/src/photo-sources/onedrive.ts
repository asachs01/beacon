/**
 * OneDrive photo folder. Graph lists the folder; image bytes are downloaded
 * and stored on the device. Nested folders are not included.
 */

import { getValidAccessToken } from '../calendar-sources/direct/oauth';
import { assertMicrosoftPhotoUrl, microsoftPhotoRedirectHeaders } from '../calendar-sources/direct/hosts';
import { requestAllowlisted, requestAllowlistedBytes } from '../calendar-sources/direct/http';
import { addScreensaverPhotoBytes, listScreensaverPhotoIds, removeScreensaverPhoto } from '../on-device/blobs';
import { isImageMime, MAX_ON_DEVICE_PHOTOS, MAX_PHOTO_BYTES } from './limits';
import { loadOnDevicePhotoSettings, saveOnDevicePhotoSettings } from './settings';

const GRAPH = 'https://graph.microsoft.com/v1.0';

export interface OneDriveEntry {
  id: string;
  name: string;
  folder: boolean;
  mimeType?: string;
}

async function graphJson(url: string, token: string): Promise<Record<string, unknown>> {
  const res = await requestAllowlisted(
    { url, method: 'GET', headers: { Authorization: `Bearer ${token}` } },
    assertMicrosoftPhotoUrl,
  );
  if (res.status === 401 || res.status === 403) throw new Error('oauth_reconnect_required');
  if (res.status < 200 || res.status >= 300) throw new Error('onedrive_list_failed');
  try {
    return JSON.parse(res.data) as Record<string, unknown>;
  } catch {
    throw new Error('onedrive_list_failed');
  }
}

export async function listOneDriveChildren(folderId?: string): Promise<OneDriveEntry[]> {
  const token = await getValidAccessToken('microsoft-photos');
  const start = folderId
    ? `${GRAPH}/me/drive/items/${encodeURIComponent(folderId)}/children?$top=200&$select=id,name,folder,file`
    : `${GRAPH}/me/drive/root/children?$top=200&$select=id,name,folder,file`;
  const out: OneDriveEntry[] = [];
  let url: string | null = start;
  while (url && out.length < 400) {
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
      });
    }
    url = typeof page['@odata.nextLink'] === 'string' ? page['@odata.nextLink'] as string : null;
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
    const file = await requestAllowlistedBytes(
      {
        url: `${GRAPH}/me/drive/items/${encodeURIComponent(image.id)}/content`,
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      },
      assertMicrosoftPhotoUrl,
      microsoftPhotoRedirectHeaders,
    );
    if (file.status < 200 || file.status >= 300) continue;
    if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_PHOTO_BYTES) continue;
    downloaded.push(await addScreensaverPhotoBytes(file.bytes, image.mimeType || 'image/jpeg'));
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
