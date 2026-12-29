import { useState, useRef } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import {
  choreFrequencyParts,
  shouldShowChoreFrequencyBadge,
} from '../display/chore-frequency';
import { maxCompletionsOf } from '../api/chore-due';
import { Chore, FamilyMember, formatChoreValue } from '../types/family';
import { useTranslation } from '../i18n';

interface ChoreCardProps {
  chore: Chore;
  member: FamilyMember;
  isCompleted: boolean;
  /** Completions in the current period for this member (for multi-count chores). */
  periodCount?: number;
  onComplete: () => void;
  onUncomplete: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  currencySymbol?: string;
  /** Today's completion was recorded with by: 'guest'. */
  checkedOffByGuest?: boolean;
  /** Settings → General → Week Starts On (0 Sunday / 1 Monday). */
  weekStartsOn?: number;
}

function formatCents(cents: number, currencySymbol: string): string {
  return formatChoreValue(cents, currencySymbol);
}

export function ChoreCard({
  chore,
  member,
  isCompleted,
  periodCount = 0,
  onComplete,
  onUncomplete,
  onEdit,
  onDelete,
  currencySymbol = '$',
  checkedOffByGuest = false,
  weekStartsOn = 0,
}: ChoreCardProps) {
  const { t, dateLocale } = useTranslation();
  const [animating, setAnimating] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const [swiped, setSwiped] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const maxCompletions = maxCompletionsOf(chore);
  const showProgress = maxCompletions > 1;
  const canDecrement = showProgress && periodCount > 0 && periodCount < maxCompletions;

  const handleToggle = () => {
    if (isCompleted) {
      onUncomplete();
      return;
    }
    setAnimating(true);
    onComplete();
    setTimeout(() => setAnimating(false), 600);
  };

  const handleDecrement = (event: React.MouseEvent) => {
    event.stopPropagation();
    onUncomplete();
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    setSwiped(false);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const diff = e.changedTouches[0].clientX - touchStartX.current;
    // Swipe left to "skip" — just visual feedback
    if (diff < -80) {
      setSwiped(true);
      setTimeout(() => setSwiped(false), 2000);
    }
    touchStartX.current = null;
  };

  const handleDeleteClick = () => {
    if (confirmDelete) {
      onDelete?.();
      setConfirmDelete(false);
    } else {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3000);
    }
  };

  const value = formatCents(chore.value_cents, currencySymbol);
  const showFrequency = shouldShowChoreFrequencyBadge(chore);
  const frequencyParts = showFrequency
    ? choreFrequencyParts(chore, t, dateLocale, weekStartsOn)
    : null;

  return (
    <div
      className={`chore-card ${isCompleted ? 'chore-card--done' : ''} ${swiped ? 'chore-card--swiped' : ''}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="chore-card-left">
        <span
          className="chore-card-avatar"
          style={{ backgroundColor: member.color + '22', borderColor: member.color }}
        >
          {member.avatar}
        </span>
      </div>

      <div className="chore-card-body">
        <span className={`chore-card-name ${isCompleted ? 'chore-card-name--done' : ''}`}>
          {chore.icon && <span className="chore-card-icon">{chore.icon}</span>}
          <span className="chore-card-title">{chore.name}</span>
        </span>
        {frequencyParts && (
          <span className="chore-card-frequency">
            <span className="chore-card-frequency-label">{frequencyParts.frequency}</span>
            {frequencyParts.days ? (
              <span className="chore-card-frequency-days">{frequencyParts.days}</span>
            ) : null}
          </span>
        )}
        {showProgress && (
          <span className="chore-card-progress" aria-label={t('chores.periodProgress', { count: String(periodCount), max: String(maxCompletions) })}>
            {periodCount}/{maxCompletions}
          </span>
        )}
        {isCompleted && checkedOffByGuest && (
          <span className="guest-checked-label">{t('chores.checkedOffByGuest')}</span>
        )}
        {(value || onEdit || onDelete) && (
          <div className="chore-card-meta">
            {value && <span className="chore-card-value">{value}</span>}
            {(onEdit || onDelete) && (
              <div className="chore-card-actions">
                {onEdit && (
                  <button
                    type="button"
                    className="chore-card-action-btn"
                    onClick={onEdit}
                    aria-label={`Edit ${chore.name}`}
                  >
                    <Pencil size={15} />
                  </button>
                )}
                {onDelete && (
                  <button
                    type="button"
                    className="chore-card-action-btn chore-card-action-btn--danger"
                    onClick={handleDeleteClick}
                    aria-label={`Delete ${chore.name}`}
                  >
                    {confirmDelete ? (
                      <span className="chore-card-action-confirm">Sure?</span>
                    ) : (
                      <Trash2 size={15} />
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {canDecrement && (
        <button
          type="button"
          className="chore-card-undo"
          onClick={handleDecrement}
          aria-label={t('chores.undoOneCompletion', { name: chore.name })}
        >
          −1
        </button>
      )}

      <button
        type="button"
        className={`chore-checkbox ${isCompleted ? 'chore-checkbox--checked' : ''} ${animating ? 'chore-checkbox--bounce' : ''}`}
        onClick={handleToggle}
        aria-label={isCompleted ? `Undo ${chore.name}` : `Complete ${chore.name}`}
      >
        {isCompleted && (
          <svg className="chore-checkmark" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
            <polyline points="4 12 10 18 20 6" />
          </svg>
        )}
        {!isCompleted && showProgress && periodCount > 0 && (
          <span className="chore-checkbox-count">{periodCount}</span>
        )}
      </button>

      {swiped && <div className="chore-card-skip">Skipped</div>}
    </div>
  );
}
