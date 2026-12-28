import { describe, expect, it } from 'vitest';
import { parseIcs, unfoldIcsLines } from './ics-parser';

const RANGE = {
  rangeStart: new Date('2026-01-01T00:00:00'),
  rangeEnd: new Date('2026-12-31T23:59:59'),
  calendarId: 'feed-1',
  calendarName: 'Family',
  color: '#8b5cf6',
};

describe('unfoldIcsLines', () => {
  it('joins folded lines', () => {
    const text = 'DESCRIPTION:Hello\r\n  world\r\nSUMMARY:Hi\r\n';
    expect(unfoldIcsLines(text)).toEqual(['DESCRIPTION:Hello world', 'SUMMARY:Hi', '']);
  });
});

describe('parseIcs', () => {
  it('parses an all-day event', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:allday-1
DTSTART;VALUE=DATE:20260618
DTEND;VALUE=DATE:20260619
SUMMARY:School picnic
END:VEVENT
END:VCALENDAR`;
    const events = parseIcs(ics, RANGE);
    expect(events).toHaveLength(1);
    expect(events[0].allDay).toBe(true);
    expect(events[0].start).toBe('2026-06-18');
    expect(events[0].end).toBe('2026-06-19');
    expect(events[0].title).toBe('School picnic');
  });

  it('parses a timed UTC event', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:timed-1
DTSTART:20260315T180000Z
DTEND:20260315T190000Z
SUMMARY:Soccer
LOCATION:Field 2
END:VEVENT
END:VCALENDAR`;
    const events = parseIcs(ics, RANGE);
    expect(events).toHaveLength(1);
    expect(events[0].allDay).toBe(false);
    expect(events[0].start).toBe('2026-03-15T18:00:00.000Z');
    expect(events[0].location).toBe('Field 2');
  });

  it('handles folded DESCRIPTION lines and escapes', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:fold-1
DTSTART;VALUE=DATE:20260401
DTEND;VALUE=DATE:20260402
SUMMARY:Notes
DESCRIPTION:Line one\\nLine two\\, still
  going
END:VEVENT
END:VCALENDAR`;
    const events = parseIcs(ics, RANGE);
    expect(events[0].description).toContain('Line one\nLine two, still going');
  });

  it('expands a daily RRULE with COUNT', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:daily-1
DTSTART;VALUE=DATE:20260601
DTEND;VALUE=DATE:20260602
SUMMARY:Meds
RRULE:FREQ=DAILY;COUNT=3
END:VEVENT
END:VCALENDAR`;
    const events = parseIcs(ics, RANGE);
    expect(events).toHaveLength(3);
    expect(events.map((e) => e.start)).toEqual(['2026-06-01', '2026-06-02', '2026-06-03']);
  });

  it('expands a weekly BYDAY RRULE', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:weekly-1
DTSTART:20260601T090000
DTEND:20260601T100000
SUMMARY:Standup
RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4
END:VEVENT
END:VCALENDAR`;
    const events = parseIcs(ics, {
      ...RANGE,
      rangeStart: new Date('2026-06-01T00:00:00'),
      rangeEnd: new Date('2026-06-30T23:59:59'),
    });
    expect(events.length).toBeGreaterThanOrEqual(4);
    expect(events.slice(0, 4).every((e) => e.title === 'Standup')).toBe(true);
  });

  it('expands a monthly RRULE', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:monthly-1
DTSTART;VALUE=DATE:20260115
DTEND;VALUE=DATE:20260116
SUMMARY:Pay rent
RRULE:FREQ=MONTHLY;COUNT=3
END:VEVENT
END:VCALENDAR`;
    const events = parseIcs(ics, RANGE);
    expect(events.map((e) => e.start)).toEqual(['2026-01-15', '2026-02-15', '2026-03-15']);
  });

  it('honors EXDATE exclusions', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:ex-1
DTSTART;VALUE=DATE:20260701
DTEND;VALUE=DATE:20260702
SUMMARY:Daily
RRULE:FREQ=DAILY;COUNT=4
EXDATE;VALUE=DATE:20260702
END:VEVENT
END:VCALENDAR`;
    const events = parseIcs(ics, RANGE);
    expect(events.map((e) => e.start)).toEqual(['2026-07-01', '2026-07-03', '2026-07-04']);
  });

  it('returns [] for empty or invalid ICS', () => {
    expect(parseIcs('')).toEqual([]);
    expect(parseIcs('not ics')).toEqual([]);
  });

  it('preserves parent VEVENT SUMMARY/DESCRIPTION/DURATION when VALARM is nested', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:alarm-1
DTSTART:20260901T100000Z
DURATION:PT2H
SUMMARY:Parent meeting
DESCRIPTION:Parent description
BEGIN:VALARM
ACTION:DISPLAY
SUMMARY:Alarm title
DESCRIPTION:Alarm description
DURATION:PT15M
TRIGGER:-PT10M
END:VALARM
END:VEVENT
END:VCALENDAR`;
    const events = parseIcs(ics, {
      rangeStart: new Date('2026-09-01T00:00:00Z'),
      rangeEnd: new Date('2026-09-02T00:00:00Z'),
    });
    expect(events).toHaveLength(1);
    expect(events[0].title).toBe('Parent meeting');
    expect(events[0].description).toBe('Parent description');
    expect(events[0].start).toBe('2026-09-01T10:00:00.000Z');
    expect(events[0].end).toBe('2026-09-01T12:00:00.000Z');
  });
});
