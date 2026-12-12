import { useTranslation } from '../../i18n';

interface FocusProgressProps {
  done: number;
  total: number;
  variant: 'path' | 'bar';
}

/** Younger fills a path of stars. Older fills a bar and a count. No loss state. */
export function FocusProgress({ done, total, variant }: FocusProgressProps) {
  const { t } = useTranslation();
  if (total <= 0) return null;
  const label = t('focus.progress', { done: String(done), total: String(total) });
  const ratio = Math.min(1, done / total);

  if (variant === 'bar') {
    return (
      <div className="focus-progress focus-progress--bar">
        <div
          className="focus-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-label={label}
        >
          <span className="focus-bar-fill" style={{ transform: `scaleX(${ratio})` }} />
        </div>
        <span className="focus-progress-count">{t('focus.progressCount', { done: String(done), total: String(total) })}</span>
      </div>
    );
  }

  return (
    <div className="focus-progress focus-progress--path" role="img" aria-label={label}>
      {Array.from({ length: total }, (_, index) => (
        <span key={index} className={`focus-star${index < done ? ' focus-star--on' : ''}`} aria-hidden="true">★</span>
      ))}
      <span className={`focus-flag${done >= total ? ' focus-flag--on' : ''}`} aria-hidden="true">🏁</span>
    </div>
  );
}
