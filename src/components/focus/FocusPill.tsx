import { useTranslation } from '../../i18n';

interface FocusPillProps {
  label: string;
  done: boolean;
  disabled?: boolean;
  icon?: string;
  reward?: string;
  completing?: boolean;
  onClick: () => void;
}

function motionAllowed(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** True when a completion animation should run. */
export function focusPillMayAnimate(): boolean {
  return motionAllowed();
}

/**
 * Full-width tap target for a routine task or chore.
 * Pressed state is the filled color plus a check. Click again to undo.
 */
export function FocusPill({
  label,
  done,
  disabled = false,
  icon,
  reward,
  completing = false,
  onClick,
}: FocusPillProps) {
  const { t } = useTranslation();
  const classes = [
    'focus-pill',
    done ? 'focus-pill--done' : '',
    completing ? 'focus-pill--completing' : '',
  ].filter(Boolean).join(' ');

  return (
    <button
      type="button"
      className={classes}
      aria-pressed={done}
      aria-label={done ? t('focus.undoItem', { name: label }) : t('focus.completeItem', { name: label })}
      disabled={disabled}
      onClick={onClick}
    >
      {icon ? <span className="focus-pill-icon" aria-hidden="true">{icon}</span> : null}
      <span className="focus-pill-label">{label}</span>
      {reward ? <span className="focus-pill-reward">{reward}</span> : null}
      {done ? (
        <span className="focus-pill-check" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </span>
      ) : null}
    </button>
  );
}
