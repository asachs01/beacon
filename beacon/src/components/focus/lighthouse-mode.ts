export type LighthouseMode = 'webgl' | 'svg';

/**
 * The 3D lighthouse needs a live WebGL context and motion.
 * Reduced motion, a missing context, or a lost context stay on the SVG mark.
 */
export function selectLighthouseMode(input: {
  reducedMotion: boolean;
  webgl: boolean;
  contextLost?: boolean;
}): LighthouseMode {
  if (input.reducedMotion || input.contextLost || !input.webgl) return 'svg';
  return 'webgl';
}

/** jsdom and very old WebViews return null here. Callers then use the SVG. */
export function hasWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return gl !== null;
  } catch {
    return false;
  }
}
