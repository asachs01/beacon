import { useState } from 'react';
import { Routine } from '../../types/family';
import { hapticMedium, hapticSuccess } from '../../hooks/useHaptics';
import { useTranslation } from '../../i18n';
import { FocusPill, focusPillMayAnimate } from './FocusPill';

interface RoutineCardProps {
  routine: Routine;
  /** empty when this is the current period's routine */
  label: string;
  /** future-period previews render read-only */
  interactive: boolean;
  isTaskCompleted: (taskId: string) => boolean;
  onToggleTask: (taskId: string) => void;
}

export function RoutineCard({ routine, label, interactive, isTaskCompleted, onToggleTask }: RoutineCardProps) {
  const { t } = useTranslation();
  const [animatingId, setAnimatingId] = useState<string | null>(null);
  const tasks = [...routine.tasks].sort((a, b) => a.order - b.order);
  const doneCount = tasks.filter((t) => isTaskCompleted(t.id)).length;

  const handleToggle = (taskId: string) => {
    if (!interactive) return;
    if (!isTaskCompleted(taskId)) {
      if (focusPillMayAnimate()) {
        setAnimatingId(taskId);
        setTimeout(() => setAnimatingId(null), 400);
      }
      hapticMedium();
      if (doneCount === tasks.length - 1) hapticSuccess();
    }
    onToggleTask(taskId);
  };

  return (
    <section className={`focus-card ${interactive ? '' : 'focus-card--preview'}`}>
      <header className="focus-card-header">
        <h2 className="focus-card-title">{routine.name}</h2>
        {label ? (
          <span className="focus-card-badge">{label}</span>
        ) : (
          <span className="focus-card-count">
            {doneCount === tasks.length && tasks.length > 0 ? t('focus.done') : `${doneCount}/${tasks.length}`}
          </span>
        )}
      </header>
      <ul className="focus-checklist">
        {tasks.map((task) => {
          const done = isTaskCompleted(task.id);
          return (
            <li key={task.id}>
              <FocusPill
                label={task.name}
                done={done}
                disabled={!interactive}
                completing={animatingId === task.id}
                onClick={() => handleToggle(task.id)}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
