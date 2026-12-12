import type { TimeOfDay } from './period';

interface FocusSceneProps {
  period: TimeOfDay;
  windDown: boolean;
}

/** Illustrated sky behind the header. Motion is opacity and transform only. */
export function FocusScene({ period, windDown }: FocusSceneProps) {
  const scene = windDown ? 'evening' : period;
  return (
    <div className={`focus-scene focus-scene--${scene}${windDown ? ' focus-scene--wind' : ''}`} aria-hidden="true">
      <svg className="focus-scene-svg" viewBox="0 0 1280 220" preserveAspectRatio="xMidYMid slice">
        {scene === 'morning' && (
          <>
            <circle className="focus-sun" cx="180" cy="120" r="42" />
            <path d="M0 170 C 180 130, 360 190, 560 150 C 760 110, 980 180, 1280 140 L 1280 220 L 0 220 Z" />
          </>
        )}
        {scene === 'afternoon' && (
          <>
            <circle className="focus-sun" cx="980" cy="70" r="48" />
            <path d="M0 160 C 220 120, 420 180, 680 140 C 900 110, 1100 170, 1280 130 L 1280 220 L 0 220 Z" />
          </>
        )}
        {scene === 'evening' && (
          <>
            <circle className="focus-moon" cx="1040" cy="64" r="28" />
            <circle className="focus-star-dot" cx="180" cy="48" r="3" />
            <circle className="focus-star-dot" cx="320" cy="80" r="2" />
            <circle className="focus-star-dot" cx="540" cy="40" r="2.5" />
            <circle className="focus-star-dot" cx="760" cy="72" r="2" />
            <path d="M0 168 C 200 140, 400 190, 640 156 C 880 122, 1080 180, 1280 150 L 1280 220 L 0 220 Z" />
          </>
        )}
      </svg>
    </div>
  );
}
