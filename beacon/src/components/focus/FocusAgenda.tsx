import { addDays, format, parseISO, startOfDay, startOfWeek } from 'date-fns';
import { useTranslation } from '../../i18n';
import type { CalendarEvent } from '../../types';
import type { FamilyMember } from '../../types/family';
import {
  kidCalendarScope,
  kidSeesEvent,
  nextUpEvent,
  occursOn,
  ownCalendarIds,
  type KidCalendarScope,
} from './kid-model';

interface FocusAgendaProps {
  member: FamilyMember;
  events: CalendarEvent[];
  now: Date;
  weekStartsOn: 0 | 1;
  timeFormat: '12h' | '24h';
  scope?: KidCalendarScope;
}

function byStart(a: CalendarEvent, b: CalendarEvent): number {
  return a.start.localeCompare(b.start) || a.title.localeCompare(b.title);
}

/**
 * Read-only calendar for the older Kid Display.
 * My day (the child's events plus Family) unless a parent chooses everyone.
 * No create, edit, drag, or navigation.
 */
export function FocusAgenda({
  member,
  events,
  now,
  weekStartsOn,
  timeFormat,
  scope = kidCalendarScope(member),
}: FocusAgendaProps) {
  const { t, dateLocale } = useTranslation();
  const own = ownCalendarIds(member);
  const visible = events.filter((event) => kidSeesEvent(event, member, scope));
  const weekStart = startOfWeek(startOfDay(now), { weekStartsOn });
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const todayEvents = visible.filter((event) => occursOn(event, now)).sort(byStart);
  const upcoming = nextUpEvent(visible, now);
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

  const clock = (event: CalendarEvent) => {
    if (event.allDay) return t('common.allDay');
    const start = parseISO(event.start);
    if (Number.isNaN(start.getTime())) return '';
    return format(start, timePattern, { locale: dateLocale });
  };

  return (
    <section className="focus-calendar" aria-label={t('focus.calendar')} data-readonly="true">
      <h2 className="focus-calendar-title">{scope === 'all' ? t('focus.calendar') : t('focus.myDay')}</h2>
      {upcoming ? (
        <p className="focus-next-up">
          {t('focus.nextUp', { title: upcoming.title, time: clock(upcoming) })}
        </p>
      ) : null}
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
                {own.has(event.calendarId) ? <span className="focus-agenda-yours">{t('focus.yours')}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
      <h3 className="focus-calendar-sub">{t('focus.thisWeek')}</h3>
      <ol className="focus-day-tiles">
        {days.map((day) => {
          const isToday = startOfDay(day).getTime() === startOfDay(now).getTime();
          const dayEvents = visible.filter((event) => occursOn(event, day)).sort(byStart);
          const first = dayEvents[0];
          const firstOwn = first ? own.has(first.calendarId) : false;
          const label = [
            format(day, 'EEEE d', { locale: dateLocale }),
            dayEvents.length ? `${dayEvents.length}` : t('focus.nothingScheduled'),
            first ? first.title : '',
            firstOwn ? t('focus.yours') : '',
          ].filter(Boolean).join(', ');
          return (
            <li
              key={day.toISOString()}
              className={`focus-day-tile${isToday ? ' focus-day-tile--today' : ''}${firstOwn ? ' focus-day-tile--own' : ''}`}
              aria-current={isToday ? 'date' : undefined}
              aria-label={label}
            >
              <span className="focus-day-dow">{format(day, 'EEE', { locale: dateLocale })}</span>
              <span className="focus-day-num">{format(day, 'd', { locale: dateLocale })}</span>
              <span className="focus-day-count" aria-hidden="true">
                {dayEvents.length > 0 ? '●'.repeat(Math.min(dayEvents.length, 4)) : ''}
              </span>
              {first ? <span className="focus-day-title">{first.title}</span> : null}
              {firstOwn ? <span className="focus-day-yours">{t('focus.yours')}</span> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
