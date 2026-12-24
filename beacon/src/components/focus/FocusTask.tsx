import { Check, Volume2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { kidPhotoImageUrl } from './kid-photo';
import { pictureGlyph } from './kid-model';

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
  /** Multi-count progress label, e.g. "1/2". */
  progress?: string | null;
  emphasized?: boolean;
  completing?: boolean;
  layout?: FocusTaskLayout;
  onSpeak?: () => void;
  onClick: () => void;
  /** Decrement one completion without toggling done (multi-count chores). */
  onDecrement?: () => void;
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
  progress = null,
  emphasized = false,
  completing = false,
  layout = 'row',
  onSpeak,
  onClick,
  onDecrement,
}: FocusTaskProps) {
  const { t } = useTranslation();
  const picture = kidPhotoImageUrl(photo);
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
      {progress ? <span className="focus-task-progress">{progress}</span> : null}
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
          <Check size={32} strokeWidth={1.5} />
        </span>
      ) : null}
      {completing ? (
        <span className="focus-sparkles" aria-hidden="true">
          <span /><span /><span />
        </span>
      ) : null}
    </button>
    {onDecrement ? (
      <button
        type="button"
        className="focus-decrement"
        aria-label={t('chores.undoOneCompletion', { name: label })}
        onClick={(event) => {
          event.stopPropagation();
          onDecrement();
        }}
      >
        −1
      </button>
    ) : null}
    {onSpeak ? (
      <button type="button" className="focus-speak" aria-label={t('focus.readAloudItem', { name: label })} onClick={onSpeak}>
        <Volume2 size={24} strokeWidth={1.5} aria-hidden="true" />
      </button>
    ) : null}
    </div>
  );
}
