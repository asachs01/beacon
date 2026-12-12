import { addDays, format, parseISO, startOfDay, startOfWeek } from 'date-fns';
import { useTranslation } from '../../i18n';
import type { CalendarEvent } from '../../types';
import type { FamilyMember } from '../../types/family';

interface FocusAgendaProps {
  member: FamilyMember;
  events: CalendarEvent[];
  now: Date;
  weekStartsOn: 0 | 1;
  timeFormat: '12h' | '24h';
}

function occursOn(event: CalendarEvent, day: Date): boolean {
  const dayStart = startOfDay(day).getTime();
  const next = addDays(startOfDay(day), 1).getTime();
  const start = parseISO(event.start).getTime();
  if (Number.isNaN(start)) return false;
  let end = parseISO(event.end).getTime();
  if (Number.isNaN(end) || end <= start) end = start + 1;
  return start < next && end > dayStart;
}

function ownCalendarIds(member: FamilyMember): Set<string> {
  const ids = new Set<string>();
  if (member.calendar_entity) ids.add(member.calendar_entity);
  for (const id of member.additional_calendar_entities ?? []) {
    if (id) ids.add(id);
  }
  return ids;
}

function byStart(a: CalendarEvent, b: CalendarEvent): number {
  return a.start.localeCompare(b.start) || a.title.localeCompare(b.title);
}

/**
 * Read-only family calendar for the older Kid Display.
 * Today's agenda plus the current week. No create, edit, drag, or navigation.
 */
export function FocusAgenda({ member, events, now, weekStartsOn, timeFormat }: FocusAgendaProps) {
  const { t, dateLocale } = useTranslation();
  const own = ownCalendarIds(member);
  const weekStart = startOfWeek(startOfDay(now), { weekStartsOn });
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const todayEvents = events.filter((event) => occursOn(event, now)).sort(byStart);
  const timePattern = timeFormat === '24h' ? 'HH:mm' : 'h:mm a';

  const timeLabel = (event: CalendarEvent) => {
    if (event.allDay) return t('common.allDay');
    const start = parseISO(event.start);
    const end = parseISO(event.end);
    if (Number.isNaN(start.getTime())) return '';
    const startText = format(start, timePattern, { locale: dateLocale });
    if (Number.isNaN(end.getTime())) return startText;
    return `${startText} – ${format(end, timePattern, { locale: dateLocale })}`;
  };

  return (
    <section className="focus-calendar" aria-label={t('focus.calendar')} data-readonly="true">
      <h2 className="focus-calendar-title">{t('focus.calendar')}</h2>
      <h3 className="focus-calendar-sub">{t('common.today')}</h3>
      {todayEvents.length === 0 ? (
        <p className="focus-calendar-empty">{t('focus.nothingScheduled')}</p>
      ) : (
        <ul className="focus-agenda">
          {todayEvents.map((event) => {
            const isOwn = own.has(event.calendarId);
            return (
              <li
                key={`${event.calendarId}:${event.id}:${event.start}`}
                className={`focus-agenda-item${isOwn ? ' focus-agenda-item--own' : ''}`}
              >
                <span className="focus-agenda-time">{timeLabel(event)}</span>
                <span className="focus-agenda-title">{event.title}</span>
                <span className="focus-agenda-who">{event.calendarName}</span>
                {isOwn ? <span className="focus-agenda-yours">{t('focus.yours')}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
      <h3 className="focus-calendar-sub">{t('focus.thisWeek')}</h3>
      <div className="focus-week" role="list">
        {days.map((day) => {
          const isToday = startOfDay(day).getTime() === startOfDay(now).getTime();
          const dayEvents = events.filter((event) => occursOn(event, day)).sort(byStart);
          return (
            <div
              key={day.toISOString()}
              role="listitem"
              className={`focus-week-day${isToday ? ' focus-week-day--today' : ''}`}
              aria-current={isToday ? 'date' : undefined}
            >
              <div className="focus-week-dow">{format(day, 'EEE', { locale: dateLocale })}</div>
              <div className="focus-week-num">{format(day, 'd')}</div>
              <ul className="focus-week-events">
                {dayEvents.map((event) => {
                  const isOwn = own.has(event.calendarId);
                  const label = isOwn ? `${event.title}, ${t('focus.yours')}` : event.title;
                  return (
                    <li
                      key={`${event.calendarId}:${event.id}:${event.start}`}
                      className={`focus-week-event${isOwn ? ' focus-week-event--own' : ''}`}
                      aria-label={label}
                    >
                      <span className="focus-week-event-title">{event.title}</span>
                      {isOwn ? <span className="focus-week-yours">{t('focus.yours')}</span> : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
