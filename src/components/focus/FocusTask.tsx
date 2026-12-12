import { useTranslation } from '../../i18n';
import { kidPhotoSrc, pictureGlyph } from './kid-model';

export type FocusTaskLayout = 'card' | 'row' | 'tray' | 'now' | 'next';

interface FocusTaskProps {
  label: string;
  done: boolean;
  disabled?: boolean;
  icon?: string;
  photo?: string;
  reward?: string;
  coins?: number;
  due?: string | null;
  emphasized?: boolean;
  completing?: boolean;
  layout?: FocusTaskLayout;
  onSpeak?: () => void;
  onClick: () => void;
}

/**
 * One tappable routine step or chore.
 * The whole control is the target. A second tap undoes it.
 */
export function FocusTask({
  label,
  done,
  disabled = false,
  icon,
  photo,
  reward,
  coins = 0,
  due,
  emphasized = false,
  completing = false,
  layout = 'row',
  onSpeak,
  onClick,
}: FocusTaskProps) {
  const { t } = useTranslation();
  const picture = kidPhotoSrc(photo);
  const glyph = pictureGlyph(icon, label);
  const classes = [
    'focus-pill',
    'focus-task',
    `focus-task--${layout}`,
    done ? 'focus-pill--done' : '',
    completing ? 'focus-pill--completing' : '',
    emphasized && !done ? 'focus-task--next-up' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={`focus-task-wrap focus-task-wrap--${layout}`}>
    <button
      type="button"
      className={classes}
      aria-pressed={done}
      aria-label={done ? t('focus.undoItem', { name: label }) : t('focus.completeItem', { name: label })}
      disabled={disabled}
      onClick={onClick}
    >
      {picture ? (
        <img className="focus-task-photo" src={picture} alt="" />
      ) : (
        <span className="focus-pill-icon" aria-hidden="true">{glyph}</span>
      )}
      <span className="focus-pill-label">{label}</span>
      {layout === 'now' && !done ? <span className="focus-did-it">{t('focus.iDidIt')}</span> : null}
      {due ? <span className="focus-due">{t('focus.dueBy', { time: due })}</span> : null}
      {reward ? <span className="focus-pill-reward">{reward}</span> : null}
      {coins > 0 ? (
        <span className="focus-jar" aria-label={t('focus.coins', { count: String(coins) })}>
          {Array.from({ length: coins }, (_, index) => (
            <span key={index} aria-hidden="true">⭐</span>
          ))}
        </span>
      ) : null}
      {done ? (
        <span className="focus-pill-check" aria-hidden="true">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </span>
      ) : null}
      {completing ? (
        <span className="focus-sparkles" aria-hidden="true">
          <span /><span /><span />
        </span>
      ) : null}
    </button>
    {onSpeak ? (
      <button type="button" className="focus-speak" aria-label={t('focus.readAloudItem', { name: label })} onClick={onSpeak}>
        <span aria-hidden="true">🔊</span>
      </button>
    ) : null}
    </div>
  );
}
