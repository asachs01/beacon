import { useEffect, useState } from 'react';
import { Check, PiggyBank } from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { Chore, Routine } from '../../types/family';
import { formatChoreValue } from '../../types/family';
import { FocusBuddy } from './FocusBuddy';
import { KidLighthouse3D } from './KidLighthouse3D';
import { maxCompletionsOf } from '../../api/chore-due';
import { FocusChores } from './FocusChores';
import { FocusProgress } from './FocusProgress';
import { FocusTask } from './FocusTask';
import { RoutineCard } from './RoutineCard';
import { coinCount, formatDueClock, pictureGlyph, prefersReducedMotion, type KidBuddyId } from './kid-model';
import { useResolvedKidPhotoUrl } from './useResolvedKidPhotoUrl';
import { playKidChime } from './kid-sound';
import type { KidCelebrationIntensity } from './kid-model';
import type { TimeOfDay } from './period';

interface FocusBoardProps {
  younger: boolean;
  nowNext: boolean;
  routine: Routine | null;
  later: Routine[];
  isTaskCompleted: (taskId: string) => boolean;
  onToggleTask: (taskId: string) => void;
  chores: Chore[];
  completedChoreIds: Set<string>;
  /** Period completion counts keyed by chore id (for max_completions > 1). */
  periodCounts?: Record<string, number>;
  onToggleChore: (choreId: string) => void;
  /** Always removes the latest period completion (used by undo / −1). */
  onUncompleteChore?: (choreId: string) => void;
  currencySymbol: string;
  timeFormat: '12h' | '24h';
  sounds: boolean;
  intensity: KidCelebrationIntensity;
  speechReady: boolean;
  onSpeak: (text: string) => void;
  onCheered: () => void;
  onCelebrate: (period: TimeOfDay) => void;
  earnedCents?: number;
  goalName?: string;
  goalCents?: number;
  goalImage?: string;
  buddy?: KidBuddyId;
  /** Evening wind-down hides daytime chores and shows the sleeping companion. */
  windDown?: boolean;
  /** Evening routine finished: no open tasks, just the companion and a calm line. */
  calm?: boolean;
}

interface UndoChip {
  kind: 'task' | 'chore';
  id: string;
  label: string;
}

export function FocusBoard({
  younger,
  nowNext,
  routine,
  later,
  isTaskCompleted,
  onToggleTask,
  chores,
  completedChoreIds,
  periodCounts = {},
  onToggleChore,
  onUncompleteChore,
  currencySymbol,
  timeFormat,
  sounds,
  intensity,
  speechReady,
  onSpeak,
  onCheered,
  onCelebrate,
  earnedCents = 0,
  goalName,
  goalCents,
  goalImage,
  buddy = 'beam',
  windDown = false,
  calm = false,
}: FocusBoardProps) {
  const { t } = useTranslation();
  const [undo, setUndo] = useState<UndoChip | null>(null);
  const [laterOpen, setLaterOpen] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [animatingId, setAnimatingId] = useState<string | null>(null);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 6000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  const tasks = routine ? [...routine.tasks].sort((a, b) => a.order - b.order) : [];
  const openTasks = tasks.filter((task) => !isTaskCompleted(task.id));
  const doneTasks = tasks.filter((task) => isTaskCompleted(task.id));
  const listedChores = windDown ? [] : chores;
  const openChores = listedChores.filter((chore) => !completedChoreIds.has(chore.id));
  const doneChores = listedChores.filter((chore) => completedChoreIds.has(chore.id));
  const doneCount = doneTasks.length + doneChores.length;
  const total = tasks.length + listedChores.length;
  const showNow = younger && nowNext && openTasks.length > 0;
  const speak = speechReady ? onSpeak : undefined;

  const chime = () => {
    onCheered();
    if (sounds && !prefersReducedMotion()) playKidChime(intensity);
  };

  const completeTask = (taskId: string, label: string) => {
    const last = openTasks.length === 1 && openTasks[0].id === taskId;
    if (!prefersReducedMotion()) {
      setAnimatingId(taskId);
      window.setTimeout(() => setAnimatingId(null), 600);
    }
    onToggleTask(taskId);
    setUndo({ kind: 'task', id: taskId, label });
    chime();
    if (last && routine) onCelebrate(routine.time_of_day);
  };

  const completeChore = (choreId: string, label: string) => {
    if (!prefersReducedMotion()) {
      setAnimatingId(choreId);
      window.setTimeout(() => setAnimatingId(null), 600);
    }
    onToggleChore(choreId);
    setUndo({ kind: 'chore', id: choreId, label });
    chime();
  };

  const runUndo = () => {
    if (!undo) return;
    if (undo.kind === 'task') onToggleTask(undo.id);
    else if (onUncompleteChore) onUncompleteChore(undo.id);
    else onToggleChore(undo.id);
    setUndo(null);
  };

  const decrementChore = (choreId: string) => {
    if (onUncompleteChore) onUncompleteChore(choreId);
    else onToggleChore(choreId);
    setUndo(null);
  };

  const goalPhoto = useResolvedKidPhotoUrl(goalImage);

  if (calm) {
    return (
      <div className="focus-board focus-all-done">
        <span className="focus-all-done-stars" aria-hidden="true">
          {Array.from({ length: 14 }, (_, index) => <span key={index} />)}
        </span>
        <KidLighthouse3D progress={1} variant="winddown" />
        <FocusBuddy buddy={buddy} mood="sleep" size={112} />
        <p className="focus-all-done-title">{t('focus.allDoneToday')}</p>
        <p className="focus-all-done-soon">{t('focus.seeYouMorning')}</p>
      </div>
    );
  }

  return (
    <div className="focus-board">
      {windDown ? (
        <div className="focus-wind-buddy">
          <FocusBuddy buddy={buddy} mood="sleep" size={96} />
        </div>
      ) : null}
      <div className="focus-board-main">
      <FocusProgress done={doneCount} total={total} variant={younger ? 'path' : 'bar'} />
      {goalName && goalCents && goalCents > 0 ? (
        <div className="focus-meter focus-meter--goal">
          <div className="focus-meter-head">
            {goalPhoto ? (
              <img className="focus-savings-image" src={goalPhoto} alt="" />
            ) : (
              <PiggyBank className="focus-meter-icon" size={28} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span className="focus-meter-name">{goalName}</span>
            <span className="focus-meter-count">
              {formatChoreValue(earnedCents, currencySymbol) || '0'} / {formatChoreValue(goalCents, currencySymbol)}
            </span>
          </div>
          <div
            className="focus-bar focus-bar--goal"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={goalCents}
            aria-valuenow={Math.min(earnedCents, goalCents)}
            aria-label={t('focus.savingsOf', {
              name: goalName,
              have: formatChoreValue(earnedCents, currencySymbol) || '0',
              goal: formatChoreValue(goalCents, currencySymbol),
            })}
          >
            <span className="focus-bar-fill" style={{ transform: `scaleX(${Math.min(1, earnedCents / goalCents)})` }} />
          </div>
        </div>
      ) : null}

      {showNow && routine ? (
        <div className="focus-now-row">
          <div>
            <p className="focus-kicker">{t('focus.now')}</p>
            <FocusTask
              label={openTasks[0].name}
              done={false}
              icon={openTasks[0].icon}
              photo={openTasks[0].photo}
              due={formatDueClock(openTasks[0].dueBy, timeFormat)}
              completing={animatingId === openTasks[0].id}
              layout="now"
              onSpeak={speak ? () => speak(openTasks[0].name) : undefined}
              onClick={() => completeTask(openTasks[0].id, openTasks[0].name)}
            />
          </div>
          {openTasks[1] ? (
            <div>
              <p className="focus-kicker">{t('focus.next')}</p>
              <div className="focus-next-preview" aria-hidden="true">
                <span className="focus-pill-icon">{openTasks[1].icon || openTasks[1].name.slice(0, 1)}</span>
                <span>{openTasks[1].name}</span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {!showNow && younger && (openTasks.length > 0 || openChores.length > 0) ? (
        <ul className="focus-grid">
          {openTasks.map((task, index) => (
            <li key={task.id}>
              <FocusTask
                label={task.name}
                done={false}
                icon={task.icon}
                photo={task.photo}
                due={formatDueClock(task.dueBy, timeFormat)}
                emphasized={index === 0}
                completing={animatingId === task.id}
                layout="card"
                onSpeak={speak ? () => speak(task.name) : undefined}
                onClick={() => completeTask(task.id, task.name)}
              />
            </li>
          ))}
          {openChores.map((chore, index) => {
            const max = maxCompletionsOf(chore);
            const count = periodCounts[chore.id] ?? 0;
            const progress = max > 1 ? `${count}/${max}` : null;
            const showDecrement = max > 1 && count > 0 && count < max;
            return (
            <li key={chore.id}>
              <FocusTask
                label={chore.name}
                done={false}
                icon={chore.icon}
                photo={chore.photo}
                coins={coinCount(chore.value_cents)}
                due={formatDueClock(chore.dueBy, timeFormat)}
                progress={progress}
                emphasized={openTasks.length === 0 && index === 0}
                completing={animatingId === chore.id}
                layout="card"
                onSpeak={speak ? () => speak(chore.name) : undefined}
                onClick={() => completeChore(chore.id, chore.name)}
                onDecrement={showDecrement ? () => decrementChore(chore.id) : undefined}
              />
            </li>
            );
          })}
        </ul>
      ) : null}

      {!showNow && !younger && routine && openTasks.length > 0 ? (
        <RoutineCard
          routine={{ ...routine, tasks: openTasks }}
          label=""
          interactive
          isTaskCompleted={() => false}
          onToggleTask={(taskId) => {
            const task = openTasks.find((item) => item.id === taskId);
            if (task) completeTask(task.id, task.name);
          }}
          layout="row"
          timeFormat={timeFormat}
          onSpeak={speak}
          emphasizeFirst
        />
      ) : null}

      {(!younger || showNow) ? (
        <FocusChores
          // Full listed set + real completed ids so the header stays 1/3 (not 0/2)
          // after a finish. The list itself still only renders open chores (#424).
          chores={listedChores}
          completedIds={completedChoreIds}
          periodCounts={periodCounts}
          currencySymbol={currencySymbol}
          onToggle={(choreId) => {
            const chore = listedChores.find((item) => item.id === choreId);
            if (chore) completeChore(chore.id, chore.name);
          }}
          onDecrement={decrementChore}
          layout={younger ? 'card' : 'row'}
          pictureRewards={younger}
          timeFormat={timeFormat}
          onSpeak={speak}
          emphasizeFirst={!showNow && openTasks.length === 0}
        />
      ) : null}

      {!younger ? (
        <button
          type="button"
          className="focus-later"
          aria-pressed={hideDone}
          onClick={() => setHideDone((value) => !value)}
        >
          {hideDone ? t('focus.showCompleted') : t('focus.hideCompleted')}
        </button>
      ) : null}
      </div>

      {!hideDone && (doneTasks.length > 0 || doneChores.length > 0) ? (
        <section className="focus-done-tray" aria-label={t('focus.doneTray')}>
          <h2>{t('focus.doneTray')}</h2>
          <ul className="focus-done-list">
            {doneTasks.map((task) => (
              <li key={task.id}>
                <button
                  type="button"
                  className="focus-done-chip"
                  aria-label={t('focus.undoItem', { name: task.name })}
                  onClick={() => onToggleTask(task.id)}
                >
                  <span aria-hidden="true">{pictureGlyph(task.icon, task.name)}</span>
                  <Check className="focus-done-check" size={18} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </li>
            ))}
            {doneChores.map((chore) => (
              <li key={chore.id}>
                <button
                  type="button"
                  className="focus-done-chip"
                  aria-label={t('focus.undoItem', { name: chore.name })}
                  onClick={() => onToggleChore(chore.id)}
                >
                  <span aria-hidden="true">{pictureGlyph(chore.icon, chore.name)}</span>
                  <Check className="focus-done-check" size={18} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {later.length > 0 ? (
        <div className="focus-later-block">
          <button
            type="button"
            className="focus-later"
            aria-expanded={laterOpen}
            onClick={() => setLaterOpen((value) => !value)}
          >
            <span className="focus-later-label">{t('focus.later')}</span>
            <span className="focus-later-count">{later.length}</span>
          </button>
          {laterOpen ? (
            <ul className="focus-later-list">
              {later.map((item) => (
                <li key={item.id}>{item.name}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {!routine && chores.length === 0 ? (
        <div className="focus-empty">{t('focus.empty')}</div>
      ) : null}

      {undo ? (
        <button type="button" className="focus-oops" onClick={runUndo}>
          {t('focus.oopsUndo')}
        </button>
      ) : null}
    </div>
  );
}
