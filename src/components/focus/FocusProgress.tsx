import { useTranslation } from '../../i18n';
import { FocusBuddy } from './FocusBuddy';
import type { KidBuddyId } from './kid-model';

interface FocusProgressProps {
  done: number;
  total: number;
  variant: 'path' | 'bar';
  buddy?: KidBuddyId;
}

/** Younger fills a path of stars. Older fills a labeled bar. No loss state. */
export function FocusProgress({ done, total, variant, buddy = 'fox' }: FocusProgressProps) {
  const { t } = useTranslation();
  if (total <= 0) return null;
  const label = t('focus.progress', { done: String(done), total: String(total) });
  const ratio = Math.min(1, done / total);

  if (variant === 'bar') {
    return (
      <div className="focus-meter focus-meter--today">
        <div className="focus-meter-head">
          <span className="focus-meter-icon" aria-hidden="true">⭐</span>
          <span className="focus-meter-name">{t('focus.todayLabel')}</span>
          <span className="focus-meter-count">{t('focus.progressCount', { done: String(done), total: String(total) })}</span>
        </div>
        <div
          className="focus-bar focus-bar--today"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-label={label}
        >
          <span className="focus-bar-fill" style={{ transform: `scaleX(${ratio})` }} />
        </div>
      </div>
    );
  }

  return (
    <div
      className="focus-path"
      role="img"
      aria-label={label}
    >
      <div className="focus-path-stars">
        {Array.from({ length: total }, (_, index) => (
          <span key={index} className={`focus-star${index < done ? ' focus-star--on' : ''}`} aria-hidden="true">★</span>
        ))}
        <span className={`focus-trophy${done >= total ? ' focus-trophy--on' : ''}`} aria-hidden="true">🏆</span>
      </div>
      <span className="focus-path-walker" style={{ transform: `translateX(${Math.min(done, total) * 64}px)` }}>
        <FocusBuddy buddy={buddy} mood={done > 0 ? 'cheer' : 'idle'} size={64} decorative />
      </span>
    </div>
  );
}
