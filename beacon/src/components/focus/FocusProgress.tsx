import { useTranslation } from '../../i18n';
import { FocusBeacon } from './FocusScene';
import type { KidBuddyId } from './kid-model';

interface FocusProgressProps {
  done: number;
  total: number;
  variant: 'path' | 'bar';
  buddy?: KidBuddyId;
}

/** Younger lights a row of beacons. Older fills a labeled bar. No loss state. */
export function FocusProgress({ done, total, variant }: FocusProgressProps) {
  const { t } = useTranslation();
  if (total <= 0) return null;
  const label = t('focus.progress', { done: String(done), total: String(total) });
  const ratio = Math.min(1, done / total);

  if (variant === 'bar') {
    return (
      <div className="focus-meter focus-meter--today">
        <div className="focus-meter-head">
          <FocusBeacon glow={ratio} />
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
    <div className="focus-path" role="img" aria-label={label}>
      <div className="focus-lights">
        {Array.from({ length: total }, (_, index) => (
          <span key={index} className={`focus-light${index < done ? ' focus-light--on' : ''}`} aria-hidden="true" />
        ))}
      </div>
      <FocusBeacon glow={ratio} />
    </div>
  );
}
