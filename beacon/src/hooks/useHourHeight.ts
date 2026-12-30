import { useEffect, useState } from 'react';
import {
  DEFAULT_HOUR_HEIGHT,
  HOUR_HEIGHT_BREAKPOINTS,
  readHourHeight,
} from '../utils/hour-height';

/**
 * Live `--hour-height` from `:root`, updated on resize and at each
 * calendar breakpoint so week-grid math tracks the CSS row height.
 */
export function useHourHeight(): number {
  const [hourHeight, setHourHeight] = useState(() => readHourHeight());

  useEffect(() => {
    const sync = () => {
      const next = readHourHeight();
      setHourHeight((prev) => (prev === next ? prev : next));
    };

    sync();
    window.addEventListener('resize', sync);

    const media = HOUR_HEIGHT_BREAKPOINTS.map((bp) =>
      window.matchMedia(`(max-width: ${bp.maxWidth}px)`),
    );
    for (const mql of media) {
      mql.addEventListener('change', sync);
    }

    return () => {
      window.removeEventListener('resize', sync);
      for (const mql of media) {
        mql.removeEventListener('change', sync);
      }
    };
  }, []);

  return hourHeight || DEFAULT_HOUR_HEIGHT;
}
