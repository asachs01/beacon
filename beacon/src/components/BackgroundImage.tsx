import type { CSSProperties } from 'react';
import { backgroundImageUrl } from '../display/background-image';
import '../styles/background-image.css';

export interface BackgroundImageProps {
  /** Landscape picture id; also used on portrait screens without a portrait picture. */
  imageId: string;
  /** Optional portrait picture id. */
  portraitImageId: string;
  /** 10 to 100, percent of the picture over the theme background. */
  strength: number;
  /** Blur in px. */
  blur: number;
}

function cssUrl(url: string): string {
  return url ? `url("${url}")` : 'none';
}

/**
 * Fixed picture behind the app shell. The stylesheet picks the portrait
 * picture with an orientation media query, so a rotated screen switches
 * without a re-render. Purely decorative, so hidden from assistive tech.
 */
export function BackgroundImage({ imageId, portraitImageId, strength, blur }: BackgroundImageProps) {
  const landscape = backgroundImageUrl(imageId);
  const portrait = backgroundImageUrl(portraitImageId) || landscape;
  if (!landscape && !portrait) return null;
  const style = {
    '--beacon-background-strength': String(strength / 100),
    '--beacon-background-blur': `${blur}px`,
    '--beacon-background-landscape': cssUrl(landscape),
    '--beacon-background-portrait': cssUrl(portrait),
  } as CSSProperties;
  return (
    <div className="beacon-background" aria-hidden="true" data-testid="beacon-background" style={style}>
      <div className="beacon-background-image" />
    </div>
  );
}
