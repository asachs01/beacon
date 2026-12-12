import { useState } from 'react';
import { Chore } from '../../types/family';
import { formatChoreValue } from '../../types/family';
import { hapticMedium, hapticSuccess } from '../../hooks/useHaptics';
import { useTranslation } from '../../i18n';
import { FocusPill, focusPillMayAnimate } from './FocusPill';

interface FocusChoresProps {
  chores: Chore[];
  completedIds: Set<string>;
  currencySymbol: string;
  onToggle: (choreId: string) => void;
}

export function FocusChores({ chores, completedIds, currencySymbol, onToggle }: FocusChoresProps) {
  const { t } = useTranslation();
  const [animatingId, setAnimatingId] = useState<string | null>(null);

  if (chores.length === 0) return null;

  const remaining = chores.filter((c) => !completedIds.has(c.id)).length;

  const handleToggle = (choreId: string) => {
    if (!completedIds.has(choreId)) {
      if (focusPillMayAnimate()) {
        setAnimatingId(choreId);
        setTimeout(() => setAnimatingId(null), 400);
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
      <ul className="focus-checklist">
        {chores.map((chore) => {
          const done = completedIds.has(chore.id);
          return (
            <li key={chore.id}>
              <FocusPill
                label={chore.name}
                done={done}
                icon={chore.icon}
                reward={chore.value_cents > 0 ? formatChoreValue(chore.value_cents, currencySymbol) : undefined}
                completing={animatingId === chore.id}
                onClick={() => handleToggle(chore.id)}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
