import { Calendar } from 'lucide-react';
import { DashboardCardProps } from '../../types/dashboard-cards';
import { EventCard } from '../EventCard';
import { readBoolean } from './card-config';
import { useTranslation } from '../../i18n';

/** Per-member calendar grid (default layout's main content). */
export function FamilyCalendarCard({ config, context }: DashboardCardProps) {
  const { t } = useTranslation();
  const {
    members,
    byMember,
    other,
    todayEvents,
    onEventClick,
    selectedMemberFilter,
    toggleMemberFilter,
    onOpenPersonalFocus,
    personalFocusEnabled = false,
    isViewingToday,
    eventsLoading,
  } = context;
  const emptyLabel = eventsLoading
    ? t('dashboard.eventsLoading')
    : (isViewingToday ? t('dashboard.nothingScheduledToday') : t('dashboard.nothingScheduledThisDay'));
  const showOther = readBoolean(config, 'show_other', true);
  const openPersonal = personalFocusEnabled && typeof onOpenPersonalFocus === 'function';

  const hasMemberCalendars = members.some(
    (m) => m.calendar_entity || (m.additional_calendar_entities?.length ?? 0) > 0,
  );

  if (!hasMemberCalendars) {
    // Fallback: flat event list when no members have calendars assigned
    return (
      <div className="dash-events-fallback">
        <div className="dashboard-events-scroll">
          {todayEvents.length === 0 ? (
            <div className="dashboard-empty" aria-busy={eventsLoading || undefined}>
              {eventsLoading ? t('dashboard.eventsLoading') : t('dashboard.nothingScheduledOpen')}
            </div>
          ) : (
            <div className="dashboard-events-list">
              {todayEvents.map((event) => (
                <EventCard key={event.id} event={event} onClick={onEventClick} />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="dash-family-grid" style={{ '--member-count': members.length } as React.CSSProperties}>
      {members.map((member) => {
        const memberEvents = byMember.get(member.id) || [];
        const isSelected = selectedMemberFilter === member.id;
        return (
          <section key={member.id} className={`dash-member-col ${isSelected ? 'dash-member-col--selected' : ''}`}>
            <div className="dash-member-header-row">
              <button
                type="button"
                className="dash-member-header dash-member-header--clickable"
                onClick={() => {
                  if (openPersonal) onOpenPersonalFocus?.(member.id);
                  else toggleMemberFilter(member.id);
                }}
                aria-pressed={openPersonal ? undefined : isSelected}
                aria-label={openPersonal
                  ? t('dashboard.openPersonalFocus', { name: member.name })
                  : t('dashboard.filterChoresFor', { name: member.name })}
              >
                <span
                  className="dash-member-avatar"
                  style={{ backgroundColor: member.color + '22', borderColor: member.color }}
                >
                  {member.avatar}
                </span>
                <span className="dash-member-name" style={{ color: member.color }}>
                  {member.name}
                </span>
              </button>
              {openPersonal && (
                <button
                  type="button"
                  className="dash-member-filter"
                  onClick={() => toggleMemberFilter(member.id)}
                  aria-pressed={isSelected}
                  aria-label={t('dashboard.filterChoresFor', { name: member.name })}
                >
                  {t('dashboard.filterShort')}
                </button>
              )}
            </div>
            <div className="dash-member-events">
              {memberEvents.length === 0 ? (
                <div className="dash-member-empty" aria-busy={eventsLoading || undefined}>
                  {emptyLabel}
                </div>
              ) : (
                memberEvents.map((event) => (
                  <EventCard key={event.id} event={event} onClick={onEventClick} />
                ))
              )}
            </div>
          </section>
        );
      })}
      {showOther && other.length > 0 && (
        <section className="dash-member-col dash-member-col--other">
          <div className="dash-member-header">
            <span className="dash-member-avatar dash-member-avatar--icon" style={{ backgroundColor: 'var(--bg-hover)', borderColor: 'var(--border)' }} aria-hidden="true">
              <Calendar size={18} strokeWidth={1.5} />
            </span>
            <span className="dash-member-name">{t('dashboard.other')}</span>
          </div>
          <div className="dash-member-events">
            {other.map((event) => (
              <EventCard key={event.id} event={event} onClick={onEventClick} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
