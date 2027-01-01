import { Photo } from '../types/photos';
import { getConfig } from '../config';
import { callBeaconAction, hasToken } from './ha-rest';
import { DEMO_PHOTOS } from '../demo/fixtures';
import { isDemoMode } from '../demo/mode';
import { listScreensaverPhotoDataUrls } from '../on-device/blobs';
import { isOnDeviceMode } from '../on-device/mode';
import { getIngressBasePath, isAddOn } from '../utils/ha-env';

/**
 * Shuffles an array in place using Fisher-Yates.
 */
function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Converts a filesystem-style config path (e.g. "/media/beacon/photos") into
 * the media-source:// content id browse_media actually expects. HA's local
 * media root IS /media, so the id is everything after that prefix.
 */
function toMediaSourceId(path: string): string {
  const trimmed = path.trim();
  // A media-source id can point at any Home Assistant source, not only /media.
  if (trimmed.startsWith('media-source://')) return trimmed;
  const relative = trimmed.replace(/^\/?media\/?/, '').replace(/\/$/, '');
  return relative
    ? `media-source://media_source/local/${relative}`
    : 'media-source://media_source/local';
}

function photoRoot(photoDirectory?: string): string {
  const override = photoDirectory?.trim();
  if (override) return override;
  return getConfig().photo_directory || '/media/beacon/photos';
}

export interface MediaFolderEntry {
  media_content_id: string;
  title: string;
  media_content_type: string;
  can_expand?: boolean;
}

/** Immich directories use media_content_type "image" with can_expand: true (#355). */
export function isExpandableMediaFolder(child: {
  can_expand?: unknown;
  media_content_type?: unknown;
}): boolean {
  if (child.can_expand === true) return true;
  const type = String(child.media_content_type || '');
  return !/^(image|video|audio)/.test(type);
}

/** Playable images only — never expandable Immich directory nodes (#355). */
export function isResolvableMediaImage(child: {
  can_expand?: unknown;
  media_content_type?: unknown;
  media_class?: unknown;
  can_play?: unknown;
}): boolean {
  if (child.can_expand === true) return false;
  const type = String(child.media_content_type || '');
  if (type.startsWith('image')) return true;
  return child.media_class === 'image' && child.can_play === true;
}

interface MediaPhotosResponse {
  children?: MediaFolderEntry[];
  photos?: Array<{ url?: string; caption?: string; via?: string }>;
}

/** The subset of HomeAssistantClient used when the browser holds a token. */
export interface DirectMediaClient {
  isConnected: boolean;
  browseMedia(mediaContentId: string): Promise<unknown>;
  resolveMedia(mediaContentId: string): Promise<unknown>;
}

let directClient: DirectMediaClient | null = null;

/** The app's own Home Assistant websocket, used outside the Beacon server. */
export function attachPhotoClient(client: DirectMediaClient | null): void {
  directClient = client;
}

/**
 * Home Assistant only serves media_source browse and resolve over its
 * WebSocket API; there is no REST route (#174). With Beacon's server
 * (add-on, Docker, paired devices) the server runs both commands. A browser
 * with its own token uses the app's websocket.
 */
async function browseMediaSource(mediaContentId: string, resolve: boolean): Promise<MediaPhotosResponse> {
  if (isAddOn()) {
    return (await callBeaconAction('/beacon-action/media-photos', {
      media_content_id: mediaContentId,
      resolve,
    })) as MediaPhotosResponse;
  }
  const client = directClient;
  if (!client?.isConnected || !hasToken()) throw new Error('Home Assistant is not connected');
  const browsed = (await client.browseMedia(mediaContentId)) as { children?: Array<Record<string, unknown>> } | null;
  const children = Array.isArray(browsed?.children) ? browsed!.children : [];
  const folders = children
    .filter((c) => isExpandableMediaFolder(c))
    .map((c) => ({
      media_content_id: String(c.media_content_id || ''),
      title: String(c.title || c.media_content_id || ''),
      media_content_type: String(c.media_content_type || ''),
      can_expand: c.can_expand === true,
    }));
  if (!resolve) return { children: folders, photos: [] };
  const haBase = (getConfig().ha_url || '').replace(/\/$/, '');
  // Immich album/user nodes use media_content_type "image" with can_expand (#355).
  const images = children.filter((c) => isResolvableMediaImage(c));
  const photos = await Promise.all(images.map(async (c) => {
    try {
      const r = (await client.resolveMedia(String(c.media_content_id))) as { url?: string; mime_type?: string } | null;
      if (!r?.url || (r.mime_type && !r.mime_type.startsWith('image/'))) return null;
      const url = /^https?:\/\//i.test(r.url) ? r.url : `${haBase}${r.url}`;
      return { url, caption: String(c.title || ''), via: 'absolute' };
    } catch {
      return null;
    }
  }));
  return { children: folders, photos: photos.filter((p): p is NonNullable<typeof p> => p !== null) };
}

/** Folders inside one media-source folder, for the Settings → Photos picker. */
export async function browseMediaFolders(mediaContentId: string | null): Promise<MediaFolderEntry[]> {
  const data = await browseMediaSource(mediaContentId ?? '', false);
  return Array.isArray(data.children) ? data.children : [];
}

async function browseAndResolvePhotos(
  mediaContentId: string,
  source: 'local' | 'ha_media',
): Promise<Photo[]> {
  if (!isAddOn() && !hasToken()) return [];

  try {
    const data = await browseMediaSource(mediaContentId, true);
    const base = isAddOn() ? getIngressBasePath() : '';
    return (data.photos || []).flatMap((photo): Photo[] => {
      if (!photo?.url) return [];
      const url = photo.via === 'beacon' ? `${base}${photo.url}` : photo.url;
      return [{ url, caption: photo.caption, source }];
    });
  } catch {
    console.warn(`Beacon: Failed to fetch ${source} photos`);
    return [];
  }
}

/**
 * Fetches photos from HA's media browser root.
 */
async function fetchHAMediaPhotos(): Promise<Photo[]> {
  return browseAndResolvePhotos('', 'ha_media');
}

/**
 * Fetches photos from the configured local directory, served via HA's
 * media source (converted from the filesystem-style photo_directory path).
 */
async function fetchLocalPhotos(photoDirectory?: string): Promise<Photo[]> {
  return browseAndResolvePhotos(toMediaSourceId(photoRoot(photoDirectory)), 'local');
}

/**
 * Photos already downloaded from link-shared Google Photos albums.
 * The browser never talks to Google; server.cjs serves the local cache.
 */
async function fetchCachedGooglePhotos(): Promise<Photo[]> {
  try {
    const base = isAddOn() ? getIngressBasePath() : '';
    const res = await fetch(`${base}/beacon-api/google-photos/photos`);
    if (!res.ok) return [];
    const data = await res.json() as { photos?: Array<{ url?: string; caption?: string }> };
    const photos = Array.isArray(data?.photos) ? data.photos : [];
    return photos.flatMap((photo): Photo[] => {
      if (!photo.url) return [];
      const url = photo.url.startsWith('http') ? photo.url : `${base}${photo.url}`;
      return [{ url, caption: photo.caption, source: 'google_photos' }];
    });
  } catch {
    return [];
  }
}

/**
 * Gets all photos from configured sources, shuffled.
 */
export async function getPhotos(
  sources: Array<'local' | 'google_photos' | 'ha_media'> = ['ha_media', 'local', 'google_photos'],
  photoDirectory?: string,
): Promise<Photo[]> {
  if (isDemoMode()) return DEMO_PHOTOS;

  if (isOnDeviceMode()) {
    const local = await listScreensaverPhotoDataUrls();
    return shuffle(local.map((row) => ({
      url: row.url,
      caption: '',
      source: 'local' as const,
    })));
  }

  const fetchers: Promise<Photo[]>[] = [];

  if (sources.includes('ha_media')) {
    fetchers.push(fetchHAMediaPhotos());
  }
  if (sources.includes('local')) {
    fetchers.push(fetchLocalPhotos(photoDirectory));
  }
  if (sources.includes('google_photos')) {
    fetchers.push(fetchCachedGooglePhotos());
  }

  const results = await Promise.all(fetchers);
  const allPhotos = results.flat();

  return shuffle(allPhotos);
}
