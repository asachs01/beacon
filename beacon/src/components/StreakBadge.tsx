import { useState } from 'react';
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

  if (streak.current === 0 && streak.longest === 0) return null;

  const isHot = streak.current >= 7;
  const sizeClass = `streak-badge--${size}`;
  const hotClass = isHot ? 'streak-badge--hot' : '';
  const iconSize = size === 'sm' ? 12 : size === 'lg' ? 18 : 14;

  return (
    <button
      type="button"
      className={`streak-badge ${sizeClass} ${hotClass}`}
      onClick={() => setShowLongest((v) => !v)}
      aria-label={t('streak.longestTooltip', { count: streak.longest })}
    >
      <Flame className="streak-fire" size={iconSize} strokeWidth={1.5} aria-hidden="true" />
      <span className="streak-count">
        {showLongest ? (
          <>
            <span className="streak-label">{t('streak.best')}</span> {streak.longest}
          </>
        ) : (
          streak.current
        )}
      </span>
    </button>
  );
}
