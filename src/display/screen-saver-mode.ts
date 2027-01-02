/** What the idle screen saver shows. Clock is the historical behavior. */
export type ScreenSaverMode = 'clock' | 'photos' | 'photos_clock' | 'camera' | 'camera_clock';

const SCREEN_SAVER_MODES: readonly ScreenSaverMode[] = [
  'clock',
  'photos',
  'photos_clock',
  'camera',
  'camera_clock',
];

/** Unknown or missing values stay on the clock so existing installs do not change. */
export function normalizeScreenSaverMode(value: unknown): ScreenSaverMode {
  return SCREEN_SAVER_MODES.includes(value as ScreenSaverMode) ? (value as ScreenSaverMode) : 'clock';
}

export function screenSaverModeShowsPhotos(mode: ScreenSaverMode): boolean {
  return mode === 'photos' || mode === 'photos_clock';
}

export function screenSaverModeShowsCamera(mode: ScreenSaverMode): boolean {
  return mode === 'camera' || mode === 'camera_clock';
}
