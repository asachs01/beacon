import { useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { Chore, FamilyMember, STAR_CURRENCY, UNCREDITED_MEMBER_ID, formatChoreValue } from '../types/family';
import { ChoreCard } from './ChoreCard';
import { StreakBadge } from './StreakBadge';
import { useChores } from '../hooks/useChores';
import { useFamily } from '../hooks/useFamily';
import { useSettings } from '../hooks/useSettings';
import { useTranslation } from '../i18n';
import { choreDaysToSave, formatChoreDays, weekdayName, weekdayOrder } from '../display/chore-days';
import {
  choreFrequencyParts,
  shouldShowChoreFrequencyBadge,
} from '../display/chore-frequency';
import { guestCompletionBy } from '../display/guest-mode';
import { normalizeMaxCompletions } from '../api/chore-due';
import { KidTaskFields } from './focus/KidTaskFields';

const EMPTY_CHORE_FORM = {
  name: '',
  value_cents: 100,
  frequency: 'daily' as Chore['frequency'],
  daysOfWeek: [] as number[],
  max_completions: 1,
  assigned_to: [] as string[],
  icon: '🧹',
  photo: '',
  dueBy: '',
};

interface UnassignedChoreCardProps {
  chore: Chore;
  members: FamilyMember[];
  onClaim: (choreId: string, memberId: string) => void;
  onComplete: (choreId: string, memberId: string) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  allowClaim?: boolean;
  /** Guest check-off of this open chore, stored with no family member. */
  checkedOffByGuest?: boolean;
  currencySymbol?: string;
  weekStartsOn?: number;
}

function UnassignedChoreCard({
  chore,
  members,
  onClaim,
  onComplete,
  onEdit,
  onDelete,
  allowClaim = true,
  checkedOffByGuest = false,
  currencySymbol = '$',
  weekStartsOn = 0,
}: UnassignedChoreCardProps) {
  const { t, dateLocale } = useTranslation();
  const [showMemberPicker, setShowMemberPicker] = useState(false);
  const [pickerAction, setPickerAction] = useState<'claim' | 'complete'>('claim');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleMemberSelect = (memberId: string) => {
    if (pickerAction === 'claim') {
      onClaim(chore.id, memberId);
    } else {
      onComplete(chore.id, memberId);
    }
    setShowMemberPicker(false);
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

  const value = formatChoreValue(chore.value_cents, currencySymbol);
  const showFrequency = shouldShowChoreFrequencyBadge(chore);
  const frequencyParts = showFrequency
    ? choreFrequencyParts(chore, t, dateLocale, weekStartsOn)
    : null;

  return (
    <div className="unassigned-chore-card">
      <div className="chore-card-body">
        <span className="chore-card-name">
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
        {value && <span className="chore-card-value">{value}</span>}
        {checkedOffByGuest && (
          <span className="guest-checked-label">{t('chores.checkedOffByGuest')}</span>
        )}
      </div>

      <div className="chore-card-actions">
        {allowClaim && (
        <button
          type="button"
          className="btn btn--sm btn--secondary"
          onClick={() => {
            setPickerAction('claim');
            setShowMemberPicker(true);
          }}
        >
          {t('chores.claim')}
        </button>
        )}
        <button
          type="button"
          className="btn btn--sm btn--primary"
          onClick={() => {
            if (!allowClaim) {
              onComplete(chore.id, UNCREDITED_MEMBER_ID);
              return;
            }
            setPickerAction('complete');
            setShowMemberPicker(true);
          }}
        >
          {t('chores.complete')}
        </button>
        {onEdit && (
        <button
          type="button"
          className="chore-card-action-btn"
          onClick={onEdit}
          aria-label={t('chores.editChoreAria', { name: chore.name })}
        >
          <Pencil size={15} />
        </button>
        )}
        {onDelete && (
        <button
          type="button"
          className="chore-card-action-btn chore-card-action-btn--danger"
          onClick={handleDeleteClick}
          aria-label={t('chores.deleteChoreAria', { name: chore.name })}
        >
          {confirmDelete ? (
            <span className="chore-card-action-confirm">{t('common.sure')}</span>
          ) : (
            <Trash2 size={15} />
          )}
        </button>
        )}
      </div>

      {showMemberPicker && (
        <div className="modal-overlay" onClick={() => setShowMemberPicker(false)}>
          <div className="modal modal--sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                {pickerAction === 'claim' ? t('chores.whoClaims') : t('chores.whoCompleted')}
              </h2>
              <button
                type="button"
                className="modal-close"
                onClick={() => setShowMemberPicker(false)}
              >
                {'\u00D7'}
              </button>
            </div>
            <div className="modal-body">
              <div className="chores-assign-grid">
                {members.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="chores-assign-btn"
                    onClick={() => handleMemberSelect(m.id)}
                    style={{ borderColor: m.color, backgroundColor: m.color + '15' }}
                  >
                    <span>{m.avatar}</span>
                    <span>{m.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ChoresView({ guestActive = false }: { guestActive?: boolean }) {
  const { t, dateLocale } = useTranslation();
  const { members } = useFamily();
  const { settings } = useSettings();
  const {
    chores,
    addChore,
    updateChore,
    removeChore,
    completeChore,
    uncompleteChore,
    isChoreCompletedToday,
    getChorePeriodProgress,
    isChoreOnChart,
    isChoreCheckedByGuest,
    getStreakForMember,
    getChoresForMember,
    getMemberProgress,
    offDayChores,
    weekStartsOn,
  } = useChores();

  const [showForm, setShowForm] = useState(false);
  const [editingChoreId, setEditingChoreId] = useState<string | null>(null);
  const [newChore, setNewChore] = useState({ ...EMPTY_CHORE_FORM });

  const isEditing = editingChoreId !== null;

  const openAddForm = (presetMemberId?: string) => {
    setNewChore({
      ...EMPTY_CHORE_FORM,
      assigned_to: presetMemberId ? [presetMemberId] : [],
    });
    setEditingChoreId(null);
    setShowForm(true);
  };

  const handleStartEdit = (chore: Chore) => {
    setNewChore({
      name: chore.name,
      value_cents: chore.value_cents,
      frequency: chore.frequency,
      daysOfWeek: [...(chore.daysOfWeek ?? [])],
      max_completions: chore.max_completions && chore.max_completions > 1 ? chore.max_completions : 1,
      assigned_to: [...chore.assigned_to],
      icon: chore.icon || '🧹',
      photo: chore.photo || '',
      dueBy: chore.dueBy || '',
    });
    setEditingChoreId(chore.id);
    setShowForm(true);
  };

  const handleCloseForm = () => {
    setShowForm(false);
    setEditingChoreId(null);
    setNewChore({ ...EMPTY_CHORE_FORM });
  };

  const handleSaveChore = () => {
    if (!newChore.name.trim()) return;

    const maxCompletions = normalizeMaxCompletions(newChore.frequency, newChore.max_completions);
    const payload = {
      name: newChore.name.trim(),
      value_cents: newChore.value_cents,
      frequency: newChore.frequency,
      daysOfWeek: choreDaysToSave(newChore.daysOfWeek),
      max_completions: maxCompletions,
      assigned_to: newChore.assigned_to,
      icon: newChore.icon,
      photo: newChore.photo || undefined,
      dueBy: newChore.dueBy || undefined,
    };

    if (isEditing) {
      updateChore(editingChoreId, payload);
    } else {
      addChore(payload);
    }

    handleCloseForm();
  };

  const handleDeleteChore = (id: string) => {
    removeChore(id);
    if (editingChoreId === id) {
      handleCloseForm();
    }
  };

  const toggleAssigned = (memberId: string) => {
    setNewChore((prev) => ({
      ...prev,
      assigned_to: prev.assigned_to.includes(memberId)
        ? prev.assigned_to.filter((id) => id !== memberId)
        : [...prev.assigned_to, memberId],
    }));
  };

  const memberChoreGroups = members.map((member) => ({
    member,
    chores: getChoresForMember(member.id),
    progress: getMemberProgress(member.id),
    streak: getStreakForMember(member.id),
  }));

  const unassignedChores = chores.filter((c) => c.assigned_to.length === 0 && isChoreOnChart(c.id, null));

  const handleClaimChore = (choreId: string, memberId: string) => {
    const chore = chores.find((c) => c.id === choreId);
    if (!chore) return;
    updateChore(choreId, {
      assigned_to: [...chore.assigned_to, memberId],
    });
  };

  const handleCompleteUnassigned = (choreId: string, memberId: string) => {
    completeChore(choreId, memberId, guestCompletionBy(guestActive));
  };

  return (
    <div className="chores-view">
      <header className="chores-view-header">
        <h1 className="chores-view-title">{t('chores.title')}</h1>
        {members.length > 0 && !guestActive && (
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => openAddForm()}
          >
            <Plus size={16} strokeWidth={2} />
            {t('chores.addChore')}
          </button>
        )}
      </header>

      {members.length === 0 ? (
        <div className="chores-empty">
          {t('chores.addMembersFirst')}
        </div>
      ) : (
        <>
          {unassignedChores.length > 0 && (
            <section className="chores-unassigned-section">
              <h2 className="chores-section-title">{t('chores.openChores')}</h2>
              <div className="chores-unassigned-list">
                {unassignedChores.map((chore) => (
                  <UnassignedChoreCard
                    key={chore.id}
                    chore={chore}
                    members={members}
                    onClaim={handleClaimChore}
                    onComplete={handleCompleteUnassigned}
                    onEdit={guestActive ? undefined : () => handleStartEdit(chore)}
                    onDelete={guestActive ? undefined : () => handleDeleteChore(chore.id)}
                    allowClaim={!guestActive}
                    checkedOffByGuest={isChoreCheckedByGuest(chore.id, UNCREDITED_MEMBER_ID)}
                    currencySymbol={settings.currencySymbol}
                    weekStartsOn={weekStartsOn}
                  />
                ))}
              </div>
            </section>
          )}

          <div
            className="chores-family-grid"
            style={{ '--member-count': members.length } as React.CSSProperties}
          >
          {memberChoreGroups.map(({ member, chores: memberChores, progress, streak }) => (
            <section key={member.id} className="chores-member-col">
              <div className="dash-member-header">
                <span
                  className="dash-member-avatar"
                  style={{ backgroundColor: member.color + '22', borderColor: member.color }}
                >
                  {member.avatar}
                </span>
                <span className="dash-member-name" style={{ color: member.color }}>
                  {member.name}
                </span>
                <StreakBadge streak={streak} size="sm" />
              </div>

              {memberChores.length > 0 && (
                <div className="chores-progress">
                  <div className="chores-progress-bar">
                    <div
                      className="chores-progress-fill"
                      style={{
                        width: `${progress.total > 0 ? (progress.completed / progress.total) * 100 : 0}%`,
                        backgroundColor: member.color,
                      }}
                    />
                  </div>
                  <span className="chores-progress-text">
                    {progress.completed}/{progress.total}
                  </span>
                </div>
              )}

              <div className="chores-member-col-list">
                {memberChores.length === 0 ? (
                  <div className="chores-member-empty">{t('chores.noChoresAssigned')}</div>
                ) : (
                  <div className="chores-list">
                    {memberChores.map((chore) => {
                      const progress = getChorePeriodProgress(chore.id, member.id);
                      return (
                      <ChoreCard
                        key={`${chore.id}-${member.id}`}
                        chore={chore}
                        member={member}
                        isCompleted={isChoreCompletedToday(chore.id, member.id)}
                        periodCount={progress.count}
                        onComplete={() => completeChore(chore.id, member.id, guestCompletionBy(guestActive))}
                        onUncomplete={() => uncompleteChore(chore.id, member.id)}
                        onEdit={guestActive ? undefined : () => handleStartEdit(chore)}
                        onDelete={guestActive ? undefined : () => handleDeleteChore(chore.id)}
                        checkedOffByGuest={isChoreCheckedByGuest(chore.id, member.id)}
                        currencySymbol={settings.currencySymbol}
                        weekStartsOn={weekStartsOn}
                      />
                      );
                    })}
                  </div>
                )}
              </div>

              {!guestActive && (
              <button
                type="button"
                className="chores-member-add-btn"
                onClick={() => openAddForm(member.id)}
              >
                <Plus size={14} strokeWidth={2} />
                {t('chores.addChoreFor', { name: member.name })}
              </button>
              )}
            </section>
          ))}
        </div>

          {!guestActive && offDayChores.length > 0 && (
            <details className="chores-other-days">
              <summary className="chores-section-title">
                {t('chores.otherDaysTitle', { count: String(offDayChores.length) })}
              </summary>
              <p className="chores-other-days-hint">{t('chores.otherDaysHint')}</p>
              <ul className="chores-other-days-list">
                {offDayChores.map((chore) => (
                  <li key={chore.id} className="chores-other-days-row">
                    <span className="chore-card-name">
                      {chore.icon && <span className="chore-card-icon">{chore.icon}</span>}
                      <span className="chore-card-title">{chore.name}</span>
                    </span>
                    <span className="chores-other-days-days">{formatChoreDays(chore.daysOfWeek, dateLocale, weekStartsOn)}</span>
                    <button
                      type="button"
                      className="chore-card-action-btn"
                      aria-label={t('chores.editChoreAria', { name: chore.name })}
                      onClick={() => handleStartEdit(chore)}
                    >
                      <Pencil size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {showForm && (
        <div className="modal-overlay" onClick={handleCloseForm}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">{isEditing ? t('chores.editChore') : t('chores.newChore')}</h2>
              <button type="button" className="modal-close" onClick={handleCloseForm}>
                {'\u00D7'}
              </button>
            </div>

            <div className="modal-body chores-add-form">
              {/* Icon picker */}
              <div className="form-field">
                <label className="form-label">{t('chores.icon')}</label>
                <KidTaskFields
                  icon={newChore.icon}
                  photo={newChore.photo}
                  dueBy={newChore.dueBy}
                  onChange={(patch) => setNewChore((current) => ({ ...current, ...patch, icon: patch.icon ?? current.icon, photo: patch.photo ?? current.photo, dueBy: patch.dueBy ?? current.dueBy }))}
                />
              </div>

              <div className="form-field">
                <label className="form-label">{t('chores.name')}</label>
                <input
                  type="text"
                  className="form-input"
                  value={newChore.name}
                  onChange={(e) => setNewChore((f) => ({ ...f, name: e.target.value }))}
                  placeholder={t('chores.namePlaceholder')}
                  autoFocus
                />
              </div>

              <div className="form-field">
                <label className="form-label">{t('chores.value')}</label>
                <div className="chores-value-input">
                  <span className="chores-value-prefix">
                    {settings.currencySymbol === STAR_CURRENCY ? STAR_CURRENCY : '$'}
                  </span>
                  <input
                    type="number"
                    className="form-input"
                    value={
                      settings.currencySymbol === STAR_CURRENCY
                        ? Math.round(newChore.value_cents / 100).toString()
                        : (newChore.value_cents / 100).toFixed(2)
                    }
                    onChange={(e) =>
                      setNewChore((f) => ({
                        ...f,
                        value_cents:
                          settings.currencySymbol === STAR_CURRENCY
                            ? Math.round(parseFloat(e.target.value || '0')) * 100
                            : Math.round(parseFloat(e.target.value || '0') * 100),
                      }))
                    }
                    step={settings.currencySymbol === STAR_CURRENCY ? '1' : '0.25'}
                    min="0"
                  />
                </div>
              </div>

              <div className="form-field">
                <label className="form-label">{t('chores.frequency')}</label>
                <select
                  className="form-select"
                  value={newChore.frequency}
                  onChange={(e) =>
                    setNewChore((f) => ({
                      ...f,
                      frequency: e.target.value as Chore['frequency'],
                      max_completions: e.target.value === 'once' ? 1 : f.max_completions,
                    }))
                  }
                >
                  <option value="daily">{t('chores.daily')}</option>
                  <option value="weekly">{t('chores.weekly')}</option>
                  <option value="once">{t('chores.oneTime')}</option>
                </select>
              </div>

              {newChore.frequency !== 'once' && (
                <div className="form-field">
                  <label className="form-label" htmlFor="chore-max-completions">
                    {newChore.frequency === 'weekly'
                      ? t('chores.timesPerWeek')
                      : t('chores.timesPerDay')}
                  </label>
                  <input
                    id="chore-max-completions"
                    type="number"
                    className="form-input"
                    min={1}
                    step={1}
                    value={newChore.max_completions}
                    onChange={(e) => {
                      const next = Number.parseInt(e.target.value, 10);
                      setNewChore((f) => ({
                        ...f,
                        max_completions: Number.isFinite(next) && next >= 1 ? next : 1,
                      }));
                    }}
                  />
                  <p className="chores-days-hint">{t('chores.timesPerPeriodHint')}</p>
                </div>
              )}

              <div className="form-field">
                <span className="form-label" id="chore-days-label">{t('chores.days')}</span>
                <div className="chores-days-grid" role="group" aria-labelledby="chore-days-label">
                  {weekdayOrder(weekStartsOn).map((day) => {
                    const active = newChore.daysOfWeek.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        className={`chores-assign-btn chores-day-btn ${active ? 'chores-assign-btn--active' : ''}`}
                        aria-pressed={active}
                        aria-label={weekdayName(day, dateLocale, 'long')}
                        onClick={() =>
                          setNewChore((f) => ({
                            ...f,
                            daysOfWeek: active ? f.daysOfWeek.filter((d) => d !== day) : [...f.daysOfWeek, day],
                          }))
                        }
                      >
                        {weekdayName(day, dateLocale)}
                      </button>
                    );
                  })}
                </div>
                <p className="chores-days-hint">
                  {formatChoreDays(newChore.daysOfWeek, dateLocale, weekStartsOn)
                    ? t('chores.daysHintSome', { days: formatChoreDays(newChore.daysOfWeek, dateLocale, weekStartsOn) })
                    : t('chores.daysHintEvery')}
                </p>
              </div>

              <div className="form-field">
                <label className="form-label">{t('chores.assignTo')}</label>
                <div className="chores-assign-grid">
                  {members.map((m: FamilyMember) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`chores-assign-btn ${newChore.assigned_to.includes(m.id) ? 'chores-assign-btn--active' : ''}`}
                      onClick={() => toggleAssigned(m.id)}
                      style={
                        newChore.assigned_to.includes(m.id)
                          ? { borderColor: m.color, backgroundColor: m.color + '15' }
                          : {}
                      }
                    >
                      <span>{m.avatar}</span>
                      <span>{m.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="modal-footer">
              {isEditing && (
                <button
                  type="button"
                  className="btn btn--danger"
                  onClick={() => handleDeleteChore(editingChoreId)}
                >
                  {t('common.delete')}
                </button>
              )}
              <div className="modal-footer-right">
                <button type="button" className="btn btn--secondary" onClick={handleCloseForm}>
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={handleSaveChore}
                  disabled={!newChore.name.trim()}
                >
                  {isEditing ? t('chores.saveChanges') : t('chores.addChore')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
