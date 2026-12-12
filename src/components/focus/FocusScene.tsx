import type { TimeOfDay } from './period';

interface FocusSceneProps {
  period: TimeOfDay;
  windDown: boolean;
}

/**
 * Sky behind the header. The sun and moon sit low, and the hills are drawn
 * after them, so they stay out of the name and the clock.
 */
export function FocusScene({ period, windDown }: FocusSceneProps) {
  const scene = windDown ? 'evening' : period;
  return (
    <div className={`focus-scene focus-scene--${scene}${windDown ? ' focus-scene--wind' : ''}`} aria-hidden="true">
      <svg className="focus-scene-svg" viewBox="0 0 1280 210" preserveAspectRatio="xMidYMax slice">
        {scene === 'morning' && (
          <circle className="focus-sun" cx="860" cy="176" r="58" />
        )}
        {scene === 'afternoon' && (
          <circle className="focus-sun" cx="980" cy="168" r="52" />
        )}
        {scene === 'evening' && (
          <>
            <path className="focus-moon" d="M760 62 a22 22 0 1 0 14 40 a18 18 0 1 1 -14 -40" />
            <circle className="focus-star-dot" cx="240" cy="70" r="3" />
            <circle className="focus-star-dot" cx="360" cy="96" r="2" />
            <circle className="focus-star-dot" cx="480" cy="64" r="2.5" />
            <circle className="focus-star-dot" cx="900" cy="78" r="2.5" />
            <circle className="focus-star-dot" cx="1040" cy="108" r="2" />
          </>
        )}
        <path
          fill={scene === 'evening' ? '#1a2a48' : '#7ec87a'}
          d="M0 150 C 160 118, 280 168, 460 140 C 640 112, 760 170, 980 136 C 1120 114, 1200 150, 1280 132 L 1280 210 L 0 210 Z"
        />
        <path
          fill={scene === 'evening' ? '#121c34' : '#5eae68'}
          d="M0 176 C 200 156, 380 190, 600 168 C 820 146, 1000 186, 1280 160 L 1280 210 L 0 210 Z"
        />
      </svg>
    </div>
  );
}
