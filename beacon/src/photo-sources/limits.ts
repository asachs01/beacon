export const MAX_ON_DEVICE_PHOTOS = 200;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export function isImageMime(mime: string | undefined): boolean {
  return typeof mime === 'string' && mime.toLowerCase().startsWith('image/') && !mime.toLowerCase().includes('svg');
}
