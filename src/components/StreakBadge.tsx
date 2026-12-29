import { useId, useState } from 'react';
import { Flame } from 'lucide-react';
import { Streak } from '../types/family';
import { useTranslation } from '../i18n';

interface StreakBadgeProps {
  streak: Streak;
  size?: 'sm' | 'md' | 'lg';
}

export function StreakBadge({ streak, size = 'md' }: StreakBadgeProps) {
  const { t } = useTranslation();
  const [showLongest, setShowLongest] = useState(false);
  const descriptionId = useId();

  if (streak.current === 0 && streak.longest === 0) return null;

  const isHot = streak.current >= 7;
  const sizeClass = `streak-badge--${size}`;
  const hotClass = isHot ? 'streak-badge--hot' : '';
  const iconSize = size === 'sm' ? 12 : size === 'lg' ? 18 : 14;
  // Name must include the visible count/label (label-in-name). Longest-streak
  // detail stays on aria-describedby — wall screens have no hover/title.
  const accessibleName = showLongest
    ? `${t('streak.best')} ${streak.longest}`
    : String(streak.current);
  const longestDetail = t('streak.longestTooltip', { count: streak.longest });

  return (
    <span className="streak-badge-wrap">
      <button
        type="button"
        className={`streak-badge ${sizeClass} ${hotClass}`}
        onClick={() => setShowLongest((v) => !v)}
        aria-label={accessibleName}
        aria-describedby={descriptionId}
      >
        <Flame className="streak-fire" size={iconSize} strokeWidth={1.5} aria-hidden="true" />
        <span className="streak-count" aria-hidden="true">
          {showLongest ? (
            <>
              <span className="streak-label">{t('streak.best')}</span> {streak.longest}
            </>
          ) : (
            streak.current
          )}
        </span>
      </button>
      <span id={descriptionId} className="streak-badge-desc">
        {longestDetail}
      </span>
    </span>
  );
}
