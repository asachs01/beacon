import { useState } from 'react';
import { Chore, formatChoreValue } from '../../types/family';
import { hapticMedium, hapticSuccess } from '../../hooks/useHaptics';
import { useTranslation } from '../../i18n';
import { FocusTask, type FocusTaskLayout } from './FocusTask';
import { coinCount, formatDueClock, prefersReducedMotion } from './kid-model';

interface FocusChoresProps {
  chores: Chore[];
  completedIds: Set<string>;
  currencySymbol: string;
  onToggle: (choreId: string) => void;
  layout?: Extract<FocusTaskLayout, 'card' | 'row'>;
  pictureRewards?: boolean;
  timeFormat?: '12h' | '24h';
  onSpeak?: (name: string) => void;
  emphasizeFirst?: boolean;
}

export function FocusChores({
  chores,
  completedIds,
  currencySymbol,
  onToggle,
  layout = 'row',
  pictureRewards = false,
  timeFormat = '12h',
  onSpeak,
  emphasizeFirst = false,
}: FocusChoresProps) {
  const { t } = useTranslation();
  const [animatingId, setAnimatingId] = useState<string | null>(null);

  if (chores.length === 0) return null;

  const remaining = chores.filter((c) => !completedIds.has(c.id)).length;
  const firstOpen = chores.find((c) => !completedIds.has(c.id))?.id;

  const handleToggle = (choreId: string) => {
    if (!completedIds.has(choreId)) {
      if (!prefersReducedMotion()) {
        setAnimatingId(choreId);
        setTimeout(() => setAnimatingId(null), 600);
      }
      hapticMedium();
      if (remaining === 1) hapticSuccess();
    }
    onToggle(choreId);
  };

  return (
    <section className="focus-card">
      <header className="focus-card-header">
        <h2 className="focus-card-title">{t('focus.chores')}</h2>
        <span className="focus-card-count">
          {remaining === 0 ? t('focus.done') : `${chores.length - remaining}/${chores.length}`}
        </span>
      </header>
      <ul className={layout === 'card' ? 'focus-grid' : 'focus-checklist'}>
        {chores.map((chore) => {
          const done = completedIds.has(chore.id);
          const money = chore.value_cents > 0 ? formatChoreValue(chore.value_cents, currencySymbol) : '';
          return (
            <li key={chore.id}>
              <FocusTask
                label={chore.name}
                done={done}
                icon={chore.icon}
                photo={chore.photo}
                reward={pictureRewards ? undefined : money || undefined}
                coins={pictureRewards ? coinCount(chore.value_cents) : 0}
                due={formatDueClock(chore.dueBy, timeFormat)}
                emphasized={emphasizeFirst && chore.id === firstOpen}
                completing={animatingId === chore.id}
                layout={layout}
                onSpeak={onSpeak ? () => onSpeak(chore.name) : undefined}
                onClick={() => handleToggle(chore.id)}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
