/** How screensaver photos fill the display. Cover matches previous versions. */
export type ScreenSaverPhotoFit = 'cover' | 'contain';

const FITS: readonly ScreenSaverPhotoFit[] = ['cover', 'contain'];

/** Unknown or missing values stay on cover so existing installs do not letterbox. */
export function normalizeScreenSaverPhotoFit(value: unknown): ScreenSaverPhotoFit {
  return FITS.includes(value as ScreenSaverPhotoFit) ? (value as ScreenSaverPhotoFit) : 'cover';
}
