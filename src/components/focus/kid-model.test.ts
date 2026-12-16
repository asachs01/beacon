import { describe, expect, it } from 'vitest';
import { MEMBER_COLORS, type FamilyMember } from '../../types/family';
import type { CalendarEvent } from '../../types';
import {
  ROUTINE_TEMPLATES,
  coinCount,
  contrastRatio,
  inkOn,
  kidCalendarScope,
  kidNowNextEnabled,
  kidPhotoSrc,
  kidReadAloudEnabled,
  kidSeesEvent,
  memberFillsMeetContrast,
  normalizeKidBuddy,
  normalizeSavingsGoal,
  weatherHint,
} from './kid-model';

const kid: FamilyMember = {
  id: 'sam',
  name: 'Sam',
  avatar: '🧒',
  color: '#22c55e',
  role: 'child',
  calendar_entity: 'cal-sam',
  additional_calendar_entities: ['cal-soccer'],
};

function event(calendarId: string, calendarName: string): CalendarEvent {
  return {
    id: calendarId,
    title: calendarName,
    start: '2026-06-17T16:00:00',
    end: '2026-06-17T17:00:00',
    allDay: false,
    calendarId,
    calendarName,
    color: '#22c55e',
  };
}

describe('kid display model', () => {
  it('defaults now/next on, read-aloud off, and the calendar to my day', () => {
    expect(kidNowNextEnabled({})).toBe(true);
    expect(kidNowNextEnabled({ kidNowNext: false })).toBe(false);
    expect(kidReadAloudEnabled({})).toBe(false);
    expect(kidReadAloudEnabled({ kidReadAloud: true })).toBe(true);
    expect(kidCalendarScope({})).toBe('mine');
    expect(kidCalendarScope({ kidCalendarScope: 'all' })).toBe('all');
    expect(kidCalendarScope({ kidCalendarScope: 'nope' })).toBe('mine');
    expect(normalizeKidBuddy('owl')).toBe('owl');
    expect(normalizeKidBuddy('fox')).toBe('fox');
    expect(normalizeKidBuddy('luma')).toBe('owl');
    expect(normalizeKidBuddy('dino')).toBe('star');
    expect(normalizeKidBuddy('blob')).toBe('beam');
    expect(normalizeKidBuddy('dragon')).toBe('beam');
    expect(normalizeSavingsGoal({ name: ' LEGO ', amount_cents: 4000 })).toEqual({ name: 'LEGO', amount_cents: 4000 });
    expect(normalizeSavingsGoal({ name: '', amount_cents: 10 })).toBeUndefined();
  });

  it('shows the child and Family events unless the parent asks for everyone', () => {
    const mine = [event('cal-sam', 'Sam'), event('cal-alex', 'Alex'), event('cal-family', 'Family')];
    expect(mine.filter((item) => kidSeesEvent(item, kid, 'mine')).map((item) => item.calendarId)).toEqual(['cal-sam', 'cal-family']);
    expect(mine.filter((item) => kidSeesEvent(item, kid, 'all'))).toHaveLength(3);
    expect(kidSeesEvent(event('cal-soccer', 'Soccer'), kid, 'mine')).toBe(true);
  });

  it('turns cents into jar stars and picks coat or shorts weather', () => {
    expect(coinCount(0)).toBe(0);
    expect(coinCount(50)).toBe(1);
    expect(coinCount(100)).toBe(2);
    expect(weatherHint({ temperature: 40, temperatureUnit: '°F', condition: 'sunny', humidity: 1, windSpeed: 1, forecast: [] })).toBe('coat');
    expect(weatherHint({ temperature: 82, temperatureUnit: '°F', condition: 'sunny', humidity: 1, windSpeed: 1, forecast: [] })).toBe('shorts');
    expect(weatherHint({ temperature: 28, temperatureUnit: '°C', condition: 'rainy', humidity: 1, windSpeed: 1, forecast: [] })).toBe('rain');
    expect(weatherHint({ temperature: 68, temperatureUnit: '°F', condition: 'sunny', humidity: 1, windSpeed: 1, forecast: [] })).toBe('sun');
    expect(weatherHint(null)).toBeNull();
  });

  it('keeps large text readable on every member color', () => {
    expect(memberFillsMeetContrast()).toBe(true);
    for (const color of MEMBER_COLORS) {
      expect(contrastRatio(inkOn(color), color)).toBeGreaterThanOrEqual(3);
    }
  });

  it('only allows a photo id or an image data URL', () => {
    expect(kidPhotoSrc(undefined)).toBeUndefined();
    expect(kidPhotoSrc('  abcdabcdabcdabcd  ')).toBe('/beacon-data/kid-photo/abcdabcdabcdabcd');
    expect(kidPhotoSrc('/beacon-data/kid-photo/abcdabcdabcdabcd')).toBe('/beacon-data/kid-photo/abcdabcdabcdabcd');
    expect(kidPhotoSrc('data:image/jpeg;base64,aaaa')).toBe('data:image/jpeg;base64,aaaa');
    expect(kidPhotoSrc('https://example.test/pixel.png')).toBeUndefined();
    expect(kidPhotoSrc('//example.test/pixel.png')).toBeUndefined();
    expect(kidPhotoSrc('javascript:alert(1)')).toBeUndefined();
    expect(kidPhotoSrc('data:text/html;base64,aaaa')).toBeUndefined();
    expect(kidPhotoSrc('../beacon-data/kid-photo/abcdabcdabcdabcd')).toBeUndefined();
  });

  it('prefills routine templates with icons', () => {
    expect(ROUTINE_TEMPLATES.map((template) => template.id)).toEqual(['morning', 'afterSchool', 'bedtime', 'weekend']);
    for (const template of ROUTINE_TEMPLATES) {
      expect(template.tasks.length).toBeGreaterThan(0);
      expect(template.tasks.every((task) => task.icon.length > 0)).toBe(true);
    }
  });
});
