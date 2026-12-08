import { isTabHidden } from './hidden-tabs';

/** The Music tab under Settings → Appearance → Sidebar Tabs. */
export function musicFeatureEnabled(hiddenTabs: readonly string[]): boolean {
  return !isTabHidden(hiddenTabs, 'music');
}

/**
 * The persistent bar on views other than Music and Photos. It stays hidden
 * when the Music tab is off, and when nothing is actually playing.
 */
export function showNowPlayingBar(input: {
  hiddenTabs: readonly string[];
  activeView: string;
  playerState: string | null | undefined;
}): boolean {
  return musicFeatureEnabled(input.hiddenTabs)
    && input.activeView !== 'music'
    && input.activeView !== 'photos'
    && input.playerState === 'playing';
}
