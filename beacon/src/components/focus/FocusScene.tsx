import type { CSSProperties } from 'react';

interface FocusBeaconProps {
  /** 0–1. The glow arcs brighten as the routine is finished. */
  glow?: number;
}

/**
 * The Beacon mark: a geometric lighthouse and three gold arcs.
 * Stroke and fill come from CSS tokens, not a painted sky.
 */
export function FocusBeacon({ glow = 0.35 }: FocusBeaconProps) {
  return (
    <svg
      className="focus-beacon"
      viewBox="0 0 64 64"
      aria-hidden="true"
      style={{ '--glow': glow } as CSSProperties}
    >
      <path className="focus-glow focus-glow-3" d="M10 24 A22 22 0 0 1 54 24" />
      <path className="focus-glow focus-glow-2" d="M18 24 A14 14 0 0 1 46 24" />
      <path className="focus-glow focus-glow-1" d="M24 24 A8 8 0 0 1 40 24" />
      <rect className="focus-tower" x="26" y="22" width="12" height="5" rx="1" />
      <path className="focus-tower" d="M28 27 L26 48 H38 L36 27 Z" />
      <path className="focus-tower" d="M20 48 H44 L46 56 H18 Z" />
    </svg>
  );
}
