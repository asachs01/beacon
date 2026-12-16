import { useState } from 'react';
import { Routine } from '../../types/family';
import { hapticMedium, hapticSuccess } from '../../hooks/useHaptics';
import { useTranslation } from '../../i18n';
import { FocusTask, type FocusTaskLayout } from './FocusTask';
import { formatDueClock, prefersReducedMotion } from './kid-model';

interface RoutineCardProps {
  routine: Routine;
  /** empty when this is the current period's routine */
  label: string;
  /** future-period previews render read-only */
  interactive: boolean;
  isTaskCompleted: (taskId: string) => boolean;
  onToggleTask: (taskId: string) => void;
  layout?: Extract<FocusTaskLayout, 'card' | 'row'>;
  timeFormat?: '12h' | '24h';
  onSpeak?: (name: string) => void;
  emphasizeFirst?: boolean;
}

export function RoutineCard({
  routine,
  label,
  interactive,
  isTaskCompleted,
  onToggleTask,
  layout = 'row',
  timeFormat = '12h',
  onSpeak,
  emphasizeFirst = false,
}: RoutineCardProps) {
  const { t } = useTranslation();
  const [animatingId, setAnimatingId] = useState<string | null>(null);
  const tasks = [...routine.tasks].sort((a, b) => a.order - b.order);
  const doneCount = tasks.filter((task) => isTaskCompleted(task.id)).length;
  const firstOpen = tasks.find((task) => !isTaskCompleted(task.id))?.id;

  const handleToggle = (taskId: string) => {
    if (!interactive) return;
    if (!isTaskCompleted(taskId)) {
      if (!prefersReducedMotion()) {
        setAnimatingId(taskId);
        setTimeout(() => setAnimatingId(null), 600);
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
      <ul className={layout === 'card' ? 'focus-grid' : 'focus-checklist'}>
        {tasks.map((task) => {
          const done = isTaskCompleted(task.id);
          return (
            <li key={task.id}>
              <FocusTask
                label={task.name}
                done={done}
                disabled={!interactive}
                icon={task.icon}
                photo={task.photo}
                due={formatDueClock(task.dueBy, timeFormat)}
                emphasized={emphasizeFirst && task.id === firstOpen}
                completing={animatingId === task.id}
                layout={layout}
                onSpeak={onSpeak ? () => onSpeak(task.name) : undefined}
                onClick={() => handleToggle(task.id)}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
