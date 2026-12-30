import { useMemo, useRef, useEffect, useState, useCallback } from 'react';
import {
  startOfWeek,
  addDays,
  addWeeks,
  format,
  isSameDay,
  parseISO,
  differenceInCalendarDays,
  getHours,
  getMinutes,
} from 'date-fns';
import { CalendarEvent, type CalendarLayout } from '../types';
import { computeOverlapLayout, type OverlapLayout } from '../utils/overlap-layout';
import { EventBlock } from './EventBlock';
import { EventDetailsPopover } from './EventDetailsPopover';
import { CalendarViewSwitcher } from './CalendarViewSwitcher';
import { useWeatherForecast } from '../hooks/useWeatherForecast';
import { useLocalCalendarDay, useTodayAnchor } from '../hooks/useLocalCalendarDay';
import { useHourHeight } from '../hooks/useHourHeight';
import { WeatherGlyph } from './WeatherGlyph';
import { useTranslation } from '../i18n';
import {
  currentTimeTopPx,
  eventPlacementPx,
} from '../utils/hour-height';

interface WeekCalendarProps {
  events: CalendarEvent[];
  hiddenCalendars: Set<string>;
  onEventClick: (event: CalendarEvent) => void;
  onSlotClick: (date: string, hour: number) => void;
  onEventReschedule?: (event: CalendarEvent, newDate: string, newHour: number) => void;
  /** Guests cannot create events. Hour cells stop opening the new-event form. */
  allowCreate?: boolean;
  /** Guests cannot edit events. Dragging and the edit button are turned off. */
  allowEdit?: boolean;
  onVisibleWeekChange?: (weekStart: Date) => void;
  weekStartsOn: 0 | 1;
  calendarLayout?: CalendarLayout;
  onCalendarLayoutChange?: (layout: CalendarLayout) => void;
}

const START_HOUR = 7;
const END_HOUR = 21; // 9 PM
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, i) => START_HOUR + i);

/** Number of days to show in mobile 3-day view */
const MOBILE_DAYS = 3;
const MOBILE_BREAKPOINT = 768;

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.innerWidth <= MOBILE_BREAKPOINT : false
  );

  useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`);
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mql.addEventListener('change', handler);
    setIsMobile(mql.matches);
    return () => mql.removeEventListener('change', handler);
  }, []);

  return isMobile;
}

function formatHour(hour: number): string {
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const h = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour;
  // NBSP keeps "10 AM" on one line inside the narrow phone time gutter.
  return `${h}\u00A0${ampm}`;
}

/** Describes a multi-day bar segment for the all-day row */
interface MultiDaySpan {
  event: CalendarEvent;
  /** Column index where this bar starts (0-based, relative to week) */
  startCol: number;
  /** How many day columns this bar spans */
  span: number;
  /** Row lane within the all-day area to avoid overlaps */
  lane: number;
}

export function WeekCalendar({ events, hiddenCalendars, onEventClick, onSlotClick, onEventReschedule, allowCreate = true, allowEdit = true, onVisibleWeekChange, weekStartsOn, calendarLayout = 'week', onCalendarLayoutChange }: WeekCalendarProps) {
  // Civil today, not the current instant. The red time line reads the clock
  // separately so a start-of-day value does not scroll the grid to midnight.
  const today = useLocalCalendarDay();
  const todayWeekStart = startOfWeek(today, { weekStartsOn });
  const scrollRef = useRef<HTMLDivElement>(null);
  const didInitialScroll = useRef(false);
  const isMobile = useIsMobile();
  const hourHeight = useHourHeight();
  const forecast = useWeatherForecast();
  const { t, dateLocale } = useTranslation();

  // Week navigation: offset in weeks from today's week (0 = current, +1 = next, -1 = prev).
  // Offset 0 follows today across a week boundary. Any other offset stays on the
  // week the user opened.
  const [weekOffset, setWeekOffset] = useState(0);
  const anchor = useTodayAnchor(weekOffset === 0);
  const weekStart = useMemo(
    () => startOfWeek(addWeeks(anchor, weekOffset), { weekStartsOn }),
    [anchor, weekOffset, weekStartsOn],
  );

  // Notify parent so it can refetch events for the visible week if needed
  useEffect(() => {
    onVisibleWeekChange?.(weekStart);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart.toISOString()]);

  // Drag state
  const [dragEvent, setDragEvent] = useState<CalendarEvent | null>(null);
  const [dragGhost, setDragGhost] = useState<{ date: string; hour: number } | null>(null);

  // Inline event-detail expansion
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [expandedAnchor, setExpandedAnchor] = useState<DOMRect | null>(null);

  // Mobile 3-day view: which group of days to show (0-based index into day groups)
  const todayDayIndex = differenceInCalendarDays(today, todayWeekStart);
  const initialGroup = Math.min(Math.floor(todayDayIndex / MOBILE_DAYS), Math.floor(6 / MOBILE_DAYS));
  const [mobileGroupIndex, setMobileGroupIndex] = useState(initialGroup);

  // When jumping to a different week, reset to the first mobile day-group
  useEffect(() => {
    if (weekOffset !== 0) setMobileGroupIndex(0);
  }, [weekOffset]);

  // Swipe state
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const allDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart.toISOString()]);

  // On mobile show a 3-day slice, on desktop show all 7
  const days = useMemo(() => {
    if (!isMobile) return allDays;
    const start = mobileGroupIndex * MOBILE_DAYS;
    return allDays.slice(start, Math.min(start + MOBILE_DAYS, 7));
  }, [isMobile, allDays, mobileGroupIndex]);

  const dayCount = days.length;
  const maxMobileGroup = Math.ceil(7 / MOBILE_DAYS) - 1;

  // Build date→forecast lookup for quick access in header
  const forecastByDate = useMemo(() => {
    const map = new Map<string, { condition: string; high: number; low: number }>();
    for (const f of forecast) {
      map.set(f.date, { condition: f.condition, high: f.tempHigh, low: f.tempLow });
    }
    return map;
  }, [forecast]);

  // Swipe handlers for mobile day navigation
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (!isMobile) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, [isMobile]);

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (!isMobile || !touchStartRef.current) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    // Only trigger if horizontal swipe is dominant and long enough
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0 && mobileGroupIndex < maxMobileGroup) {
        setMobileGroupIndex((prev) => prev + 1);
      } else if (dx > 0 && mobileGroupIndex > 0) {
        setMobileGroupIndex((prev) => prev - 1);
      }
    }
  }, [isMobile, mobileGroupIndex, maxMobileGroup]);

  const visibleEvents = useMemo(() => {
    return events.filter(e => !hiddenCalendars.has(e.calendarId));
  }, [events, hiddenCalendars]);

  // Separate all-day / multi-day and timed events per day.
  // Multi-day column indices are always relative to the full 7-day week
  // (allDays). On mobile, `days` is only a 3-day slice — using it for
  // startCol/endCol made days[6] undefined and dropped spanning bars.
  const { multiDaySpans, singleAllDayByDay, timedByDay, allDayLaneCount } = useMemo(() => {
    const timed = new Map<string, CalendarEvent[]>();
    const singleAllDay = new Map<string, CalendarEvent[]>();

    for (const day of days) {
      const key = format(day, 'yyyy-MM-dd');
      timed.set(key, []);
      singleAllDay.set(key, []);
    }

    const multiDayEvents: CalendarEvent[] = [];

    for (const event of visibleEvents) {
      const eventStart = parseISO(event.start);
      const eventEnd = parseISO(event.end);

      if (event.allDay) {
        // Check if it spans multiple days within the visible week
        const spanDays = differenceInCalendarDays(eventEnd, eventStart);
        if (spanDays > 1) {
          multiDayEvents.push(event);
        } else {
          // Single all-day event
          for (const day of days) {
            const dayKey = format(day, 'yyyy-MM-dd');
            const dayEnd = addDays(day, 1);
            if (eventStart < dayEnd && eventEnd > day) {
              singleAllDay.get(dayKey)?.push(event);
            }
          }
        }
      } else {
        // Timed multi-day: compare the written YYYY-MM-DD prefixes, not the
        // host-local calendar days. A 6–8 PM event with a fixed -04:00 offset
        // crosses UTC midnight and would otherwise become a false multi-day bar.
        const startDayKey = event.start.slice(0, 10);
        const endDayKey = event.end.slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(startDayKey) && startDayKey !== endDayKey) {
          multiDayEvents.push(event);
        } else {
          for (const day of days) {
            const dayKey = format(day, 'yyyy-MM-dd');
            const dayEnd = addDays(day, 1);
            if (eventStart < dayEnd && eventEnd > day) {
              timed.get(dayKey)?.push(event);
            }
          }
        }
      }
    }

    // Build multi-day spans with lane assignments
    const spans: MultiDaySpan[] = [];
    // Sort by start date, then by duration (longer first)
    const sorted = [...multiDayEvents].sort((a, b) => {
      const cmp = a.start.localeCompare(b.start);
      if (cmp !== 0) return cmp;
      return differenceInCalendarDays(parseISO(b.end), parseISO(b.start))
        - differenceInCalendarDays(parseISO(a.end), parseISO(a.start));
    });

    // Track which lanes are occupied at each column
    const laneCols: Map<number, Set<number>> = new Map();
    const weekStartDay = allDays[0];
    const weekEndDate = addDays(allDays[6], 1);

    for (const event of sorted) {
      const eventStart = parseISO(event.start);
      const eventEnd = parseISO(event.end);

      // Clamp to the full week (not the mobile 3-day slice)
      const visStart = eventStart < weekStartDay ? weekStartDay : eventStart;
      const visEnd = eventEnd > weekEndDate ? weekEndDate : eventEnd;

      const startCol = Math.max(0, differenceInCalendarDays(visStart, weekStartDay));
      const endCol = Math.min(7, differenceInCalendarDays(visEnd, weekStartDay));
      const span = endCol - startCol;

      if (span <= 0) continue;

      // Find first available lane
      let lane = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        let conflict = false;
        for (let c = startCol; c < startCol + span; c++) {
          if (laneCols.get(lane)?.has(c)) {
            conflict = true;
            break;
          }
        }
        if (!conflict) break;
        lane++;
      }

      // Reserve the lane
      if (!laneCols.has(lane)) laneCols.set(lane, new Set());
      for (let c = startCol; c < startCol + span; c++) {
        laneCols.get(lane)!.add(c);
      }

      spans.push({ event, startCol, span, lane });
    }

    const maxLane = spans.length > 0 ? Math.max(...spans.map(s => s.lane)) + 1 : 0;

    return {
      multiDaySpans: spans,
      singleAllDayByDay: singleAllDay,
      timedByDay: timed,
      allDayLaneCount: maxLane,
    };
  }, [days, allDays, visibleEvents]);

  const hasSingleAllDay = useMemo(() => {
    for (const evts of singleAllDayByDay.values()) {
      if (evts.length > 0) return true;
    }
    return false;
  }, [singleAllDayByDay]);

  const hasAnyAllDay = multiDaySpans.length > 0 || hasSingleAllDay;

  // Scroll to current hour on first paint; preserve the visible hour across
  // --hour-height breakpoint / resize changes so the grid stays aligned.
  const prevHourHeight = useRef(hourHeight);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    if (!didInitialScroll.current) {
      didInitialScroll.current = true;
      const currentHour = getHours(new Date());
      const scrollToHour = Math.max(currentHour - 1, START_HOUR);
      el.scrollTop = (scrollToHour - START_HOUR) * hourHeight;
      prevHourHeight.current = hourHeight;
      return;
    }

    if (prevHourHeight.current === hourHeight || prevHourHeight.current <= 0) {
      prevHourHeight.current = hourHeight;
      return;
    }

    const hourOffset = el.scrollTop / prevHourHeight.current;
    el.scrollTop = hourOffset * hourHeight;
    prevHourHeight.current = hourHeight;
  }, [hourHeight]);

  // --- Inline event-detail handlers ---
  const handleEventBlockClick = useCallback(
    (event: CalendarEvent, e?: React.MouseEvent<HTMLElement>) => {
      if (expandedEventId === event.id) {
        setExpandedEventId(null);
        setExpandedAnchor(null);
        return;
      }
      const rect = e?.currentTarget?.getBoundingClientRect();
      setExpandedEventId(event.id);
      setExpandedAnchor(rect ?? null);
    },
    [expandedEventId],
  );

  const closeExpanded = useCallback(() => {
    setExpandedEventId(null);
    setExpandedAnchor(null);
  }, []);

  // When events list changes (e.g. refetch on week change), clear expansion
  useEffect(() => {
    setExpandedEventId(null);
    setExpandedAnchor(null);
  }, [weekOffset]);

  const expandedEvent = useMemo(
    () => (expandedEventId ? events.find((ev) => ev.id === expandedEventId) ?? null : null),
    [expandedEventId, events],
  );

  // Week label for header ("Week of Jun 8" or "Jun 8 – 14, 2026")
  const weekLabel = useMemo(() => {
    const end = addDays(weekStart, 6);
    const sameMonth = format(weekStart, 'MMM', { locale: dateLocale }) === format(end, 'MMM', { locale: dateLocale });
    if (sameMonth) {
      return `${format(weekStart, 'MMM d', { locale: dateLocale })} – ${format(end, 'd, yyyy', { locale: dateLocale })}`;
    }
    return `${format(weekStart, 'MMM d', { locale: dateLocale })} – ${format(end, 'MMM d, yyyy', { locale: dateLocale })}`;
  }, [weekStart, dateLocale]);

  const isCurrentWeek = weekOffset === 0;

  // Calculate position and height for a timed event using live --hour-height
  function getEventStyle(event: CalendarEvent, layout?: OverlapLayout): React.CSSProperties {
    const start = parseISO(event.start);
    const end = parseISO(event.end);
    const startHour = getHours(start) + getMinutes(start) / 60;
    const endHour = getHours(end) + getMinutes(end) / 60;

    const { top, height } = eventPlacementPx({
      startHour,
      endHour,
      gridStartHour: START_HOUR,
      gridEndHour: END_HOUR,
      hourHeight,
    });

    const style: React.CSSProperties = {
      top: `${top}px`,
      height: `${height}px`,
    };

    // Side-by-side columns for overlapping events
    if (layout && layout.width < 1) {
      style.left = `calc(${layout.left * 100}% + 1px)`;
      style.width = `calc(${layout.width * 100}% - 2px)`;
      style.zIndex = layout.level + 2;
    }

    return style;
  }

  // Current time indicator — tracks the clock and --hour-height after resize
  const [currentTimeTop, setCurrentTimeTop] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const h = getHours(now) + getMinutes(now) / 60;
      setCurrentTimeTop(currentTimeTopPx(h, START_HOUR, END_HOUR, hourHeight));
    };
    tick();
    const interval = setInterval(tick, 30_000);
    return () => clearInterval(interval);
  }, [hourHeight]);

  // --- Drag handlers ---
  const handleDragStart = useCallback((event: CalendarEvent, e: React.DragEvent) => {
    setDragEvent(event);
    e.dataTransfer.effectAllowed = 'move';
    // Set minimal drag image data
    e.dataTransfer.setData('text/plain', event.id);
  }, []);

  const handleDragOver = useCallback((date: string, hour: number, e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragGhost({ date, hour });
  }, []);

  const handleDrop = useCallback((date: string, hour: number, e: React.DragEvent) => {
    e.preventDefault();
    if (dragEvent && onEventReschedule) {
      onEventReschedule(dragEvent, date, hour);
    }
    setDragEvent(null);
    setDragGhost(null);
  }, [dragEvent, onEventReschedule]);

  const handleDragEnd = useCallback(() => {
    setDragEvent(null);
    setDragGhost(null);
  }, []);

  // Dynamic grid columns based on how many days are shown
  const gridCols = `var(--time-axis-width) repeat(${dayCount}, 1fr)`;

  return (
    <div
      className="week-calendar"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Week navigation header */}
      <div className="week-nav">
        <div className="week-nav-controls">
          <button
            type="button"
            className="week-nav-btn"
            onClick={() => setWeekOffset((o) => o - 1)}
            aria-label={t('weekCalendar.previousWeek')}
          >
            &lsaquo;
          </button>
          <button
            type="button"
            className={`week-nav-today ${isCurrentWeek ? 'week-nav-today--active' : ''}`}
            onClick={() => setWeekOffset(0)}
            disabled={isCurrentWeek}
            aria-label={t('weekCalendar.jumpToCurrentWeek')}
          >
            {t('common.today')}
          </button>
          <button
            type="button"
            className="week-nav-btn"
            onClick={() => setWeekOffset((o) => o + 1)}
            aria-label={t('weekCalendar.nextWeek')}
          >
            &rsaquo;
          </button>
        </div>
        <div className="week-nav-label">{weekLabel}</div>
        <div className="week-nav-trailing">
          {onCalendarLayoutChange && (
            <CalendarViewSwitcher value={calendarLayout} onChange={onCalendarLayoutChange} />
          )}
          <div className="week-nav-jump">
            <button
              type="button"
              className="week-nav-jump-btn"
              onClick={() => setWeekOffset((o) => o - 4)}
              aria-label={t('weekCalendar.back4WeeksAria')}
              title={t('weekCalendar.back4WeeksAria')}
            >
              -4w
            </button>
            <button
              type="button"
              className="week-nav-jump-btn"
              onClick={() => setWeekOffset((o) => o + 4)}
              aria-label={t('weekCalendar.forward4WeeksAria')}
              title={t('weekCalendar.forward4WeeksAria')}
            >
              +4w
            </button>
          </div>
        </div>
      </div>

      {/* Mobile day group navigation dots */}
      {isMobile && (
        <div className="week-mobile-nav">
          <button
            type="button"
            className="week-mobile-nav-btn"
            disabled={mobileGroupIndex === 0}
            onClick={() => setMobileGroupIndex((prev) => Math.max(0, prev - 1))}
            aria-label={t('weekCalendar.previousDays')}
          >
            &lsaquo;
          </button>
          <div className="week-mobile-dots">
            {Array.from({ length: maxMobileGroup + 1 }, (_, i) => (
              <button
                key={i}
                type="button"
                className={`week-mobile-dot ${i === mobileGroupIndex ? 'week-mobile-dot--active' : ''}`}
                onClick={() => setMobileGroupIndex(i)}
                aria-label={t('weekCalendar.dayGroup', { n: i + 1 })}
              />
            ))}
          </div>
          <button
            type="button"
            className="week-mobile-nav-btn"
            disabled={mobileGroupIndex === maxMobileGroup}
            onClick={() => setMobileGroupIndex((prev) => Math.min(maxMobileGroup, prev + 1))}
            aria-label={t('weekCalendar.nextDays')}
          >
            &rsaquo;
          </button>
        </div>
      )}

      {/* Column Headers */}
      <div className="week-calendar-header" style={{ gridTemplateColumns: gridCols }}>
        <div className="week-header-spacer" />
        {days.map((day) => {
          const isToday = isSameDay(day, today);
          const dayKey = format(day, 'yyyy-MM-dd');
          const wx = forecastByDate.get(dayKey);
          return (
            <div
              key={dayKey}
              className={`week-header-day ${isToday ? 'week-header-day--today' : ''}`}
            >
              <span className="week-header-day-name">{format(day, 'EEE', { locale: dateLocale })}</span>
              <span className="week-header-day-number">{format(day, 'd')}</span>
              {wx && (
                <span className="week-header-weather">
                  <span className="week-header-weather-icon"><WeatherGlyph condition={wx.condition} size={16} /></span>
                  <span className="week-header-weather-temps">
                    {Math.round(wx.high)}° / {Math.round(wx.low)}°
                  </span>
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* All-day events area (includes multi-day spanning bars).
          The gutter label sits beside the first all-day content row so
          multi-day bars line up with "All day" instead of floating above it. */}
      {hasAnyAllDay && (
        <div className="week-allday-section">
          {/* Multi-day spanning bars (absolutely positioned over day columns) */}
          {multiDaySpans.length > 0 && (
            <div className="week-allday-multiday-wrapper">
              <div className="week-allday-label">{t('weekCalendar.allDayGutter')}</div>
              <div
                className="week-allday-spans"
                style={{ height: `${allDayLaneCount * 26 + 4}px` }}
              >
                {multiDaySpans
                  .filter((mds) => {
                    // On mobile, only show spans that overlap the visible day range
                    if (!isMobile) return true;
                    const visStart = mobileGroupIndex * MOBILE_DAYS;
                    const visEnd = Math.min(visStart + MOBILE_DAYS, 7);
                    return mds.startCol < visEnd && mds.startCol + mds.span > visStart;
                  })
                  .map((mds) => {
                    // Adjust columns for mobile view offset
                    const visStart = isMobile ? mobileGroupIndex * MOBILE_DAYS : 0;
                    const visEnd = isMobile ? Math.min(visStart + MOBILE_DAYS, 7) : 7;
                    const clampedStart = Math.max(mds.startCol - visStart, 0);
                    const clampedEnd = Math.min(mds.startCol + mds.span - visStart, visEnd - visStart);
                    const visibleSpan = clampedEnd - clampedStart;
                    if (visibleSpan <= 0) return null;

                    return (
                      <button
                        key={`multiday-${mds.event.id}`}
                        className={`event-block event-block--multiday ${expandedEventId === mds.event.id ? 'event-block--expanded' : ''}`}
                        style={{
                          left: `calc(${(clampedStart / dayCount) * 100}% + 2px)`,
                          width: `calc(${(visibleSpan / dayCount) * 100}% - 4px)`,
                          top: `${mds.lane * 26 + 2}px`,
                        }}
                        onClick={(e) => handleEventBlockClick(mds.event, e)}
                        type="button"
                        title={mds.event.title}
                        data-event-id={mds.event.id}
                      >
                        <EventBlock
                          event={mds.event}
                          onClick={handleEventBlockClick}
                          allDay
                          multiDay
                          expanded={expandedEventId === mds.event.id}
                        />
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Single all-day events — omit an empty row so multi-day bars aren't
              pushed above a vacant labeled gutter. */}
          {hasSingleAllDay && (
            <div className="week-allday-row" style={{ gridTemplateColumns: gridCols }}>
              {multiDaySpans.length > 0 ? (
                <div className="week-allday-multiday-spacer" aria-hidden="true" />
              ) : (
                <div className="week-allday-label">{t('weekCalendar.allDayGutter')}</div>
              )}
              {days.map((day) => {
                const key = format(day, 'yyyy-MM-dd');
                const dayAllDay = singleAllDayByDay.get(key) || [];
                const isToday = isSameDay(day, today);
                return (
                  <div
                    key={key}
                    className={`week-allday-cell ${isToday ? 'week-allday-cell--today' : ''}`}
                  >
                    {dayAllDay.map((event) => (
                      <EventBlock
                        key={`${event.id}-${key}`}
                        event={event}
                        onClick={handleEventBlockClick}
                        allDay
                        expanded={expandedEventId === event.id}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Time Grid */}
      <div className="week-grid-scroll" ref={scrollRef}>
        <div className="week-time-grid" style={{ gridTemplateColumns: gridCols }}>
          {/* Time axis labels */}
          {HOURS.map((hour) => (
            <div
              key={`time-${hour}`}
              className="week-time-slot"
              style={{ gridRow: hour - START_HOUR + 1 }}
            >
              <span className="week-time-label">{formatHour(hour)}</span>
            </div>
          ))}

          {/* Day columns */}
          {days.map((day, dayIndex) => {
            const key = format(day, 'yyyy-MM-dd');
            const isToday = isSameDay(day, today);
            const dayEvents = timedByDay.get(key) || [];
            const overlapLayout = computeOverlapLayout(dayEvents);

            return (
              <div
                key={key}
                className={`week-day-column ${isToday ? 'week-day-column--today' : ''}`}
                style={{
                  gridColumn: dayIndex + 2,
                  gridRow: `1 / ${HOURS.length + 1}`,
                }}
              >
                {/* Hour cells (for grid lines, click targets, and drop targets) */}
                {HOURS.map((hour) => {
                  const isGhostTarget = dragGhost?.date === key && dragGhost?.hour === hour;
                  return (
                    <div key={`cell-${hour}`} className="week-hour-cell">
                      <button
                        className={`week-hour-cell-btn ${isGhostTarget ? 'week-hour-cell-btn--drop-target' : ''}`}
                        type="button"
                        disabled={!allowCreate}
                        onClick={() => {
                          if (allowCreate) onSlotClick(key, hour);
                        }}
                        onDragOver={allowEdit ? (e) => handleDragOver(key, hour, e) : undefined}
                        onDrop={allowEdit ? (e) => handleDrop(key, hour, e) : undefined}
                        aria-label={allowCreate ? t('weekCalendar.addEventOnAt', { day: format(day, 'EEEE', { locale: dateLocale }), time: formatHour(hour) }) : undefined}
                      />
                      {/* Ghost preview */}
                      {isGhostTarget && dragEvent && (
                        <div className="drag-ghost-preview">
                          <span className="drag-ghost-title">{dragEvent.title}</span>
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Events positioned absolutely (with overlap column splitting) */}
                {dayEvents.map((event) => (
                  <EventBlock
                    key={`${event.id}-${key}`}
                    event={event}
                    onClick={handleEventBlockClick}
                    style={getEventStyle(event, overlapLayout.get(event.id))}
                    draggable={allowEdit}
                    expanded={expandedEventId === event.id}
                    onDragStart={(e) => handleDragStart(event, e)}
                    onDragEnd={handleDragEnd}
                  />
                ))}

                {/* Current time indicator */}
                {isToday && currentTimeTop !== null && (
                  <div
                    className="current-time-line"
                    style={{ top: `${currentTimeTop}px` }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Inline event details popover */}
      {expandedEvent && expandedAnchor && (
        <EventDetailsPopover
          event={expandedEvent}
          anchor={expandedAnchor}
          onClose={closeExpanded}
          onEdit={allowEdit ? () => {
            const ev = expandedEvent;
            closeExpanded();
            onEventClick(ev);
          } : undefined}
        />
      )}
    </div>
  );
}
