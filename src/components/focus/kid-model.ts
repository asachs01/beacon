import { addDays, parseISO, startOfDay } from 'date-fns';
import type { CalendarEvent, WeatherData } from '../../types';
import { MEMBER_COLORS, type FamilyMember, type Routine } from '../../types/family';

export type KidBuddyId = 'beam' | 'owl' | 'fox' | 'star';
export type KidCelebrationIntensity = 'calm' | 'normal' | 'party';
export type KidCalendarScope = 'mine' | 'all';
export type KidWeatherHint = 'coat' | 'shorts' | 'rain' | 'sun';

export const KID_BUDDIES: KidBuddyId[] = ['beam', 'owl', 'fox', 'star'];

export const BUDDY_LABEL = {
  beam: 'focus.buddyBeam',
  owl: 'focus.buddyOwl',
  fox: 'focus.buddyFox',
  star: 'focus.buddyStar',
} as const;

const LEGACY_BUDDY: Record<string, KidBuddyId> = {
  pip: 'beam',
  luma: 'owl',
  moss: 'star',
  nori: 'beam',
  dino: 'star',
  blob: 'beam',
};

/** Parent-approved avatars a child can pick without a PIN. */
export const KID_AVATARS = [
  '🧒', '👦', '👧', '👶', '🦸', '🧚', '🧑‍🚀', '🐶', '🐱', '🐰', '🦊', '🐻', '🐼', '🦁', '🐸', '🦄', '🐧', '🦉', '🦋', '🐢',
];

/** Curated pictures for routine steps and chores. */
export const KID_TASK_EMOJIS = [
  '🪥', '👕', '🎒', '🍽️', '📚', '🛏️', '🐕', '🚿', '🌙', '☀️', '⚽', '🧸',
  '🧹', '🧺', '🧼', '🍎', '🚌', '✏️', '🥤', '🦷', '🧦', '📖', '🌱', '🎵',
];

export interface KidSavingsGoal {
  name: string;
  amount_cents: number;
  image?: string;
}

export interface RoutineTemplateTask {
  nameKey:
    | 'settings.family.taskBrush'
    | 'settings.family.taskDressed'
    | 'settings.family.taskBreakfast'
    | 'settings.family.taskPack'
    | 'settings.family.taskSnack'
    | 'settings.family.taskHomework'
    | 'settings.family.taskTidy'
    | 'settings.family.taskPajamas'
    | 'settings.family.taskStory'
    | 'settings.family.taskLights'
    | 'settings.family.taskBed'
    | 'settings.family.taskOutside';
  icon: string;
}

export interface RoutineTemplate {
  id: 'morning' | 'afterSchool' | 'bedtime' | 'weekend';
  nameKey:
    | 'settings.family.templateMorning'
    | 'settings.family.templateAfterSchool'
    | 'settings.family.templateBedtime'
    | 'settings.family.templateWeekend';
  time_of_day: Routine['time_of_day'];
  tasks: RoutineTemplateTask[];
}

export const ROUTINE_TEMPLATES: RoutineTemplate[] = [
  {
    id: 'morning',
    nameKey: 'settings.family.templateMorning',
    time_of_day: 'morning',
    tasks: [
      { nameKey: 'settings.family.taskBrush', icon: '🪥' },
      { nameKey: 'settings.family.taskDressed', icon: '👕' },
      { nameKey: 'settings.family.taskBreakfast', icon: '🍽️' },
      { nameKey: 'settings.family.taskPack', icon: '🎒' },
    ],
  },
  {
    id: 'afterSchool',
    nameKey: 'settings.family.templateAfterSchool',
    time_of_day: 'afternoon',
    tasks: [
      { nameKey: 'settings.family.taskSnack', icon: '🍎' },
      { nameKey: 'settings.family.taskHomework', icon: '📚' },
      { nameKey: 'settings.family.taskTidy', icon: '🎒' },
    ],
  },
  {
    id: 'bedtime',
    nameKey: 'settings.family.templateBedtime',
    time_of_day: 'evening',
    tasks: [
      { nameKey: 'settings.family.taskPajamas', icon: '👕' },
      { nameKey: 'settings.family.taskBrush', icon: '🪥' },
      { nameKey: 'settings.family.taskStory', icon: '📖' },
      { nameKey: 'settings.family.taskLights', icon: '🌙' },
    ],
  },
  {
    id: 'weekend',
    nameKey: 'settings.family.templateWeekend',
    time_of_day: 'morning',
    tasks: [
      { nameKey: 'settings.family.taskBreakfast', icon: '🍽️' },
      { nameKey: 'settings.family.taskDressed', icon: '👕' },
      { nameKey: 'settings.family.taskBed', icon: '🛏️' },
      { nameKey: 'settings.family.taskOutside', icon: '☀️' },
    ],
  },
];

export function kidNowNextEnabled(member: { kidNowNext?: boolean }): boolean {
  return member.kidNowNext !== false;
}

export function kidReadAloudEnabled(member: { kidReadAloud?: boolean }): boolean {
  return member.kidReadAloud === true;
}

export function kidMakeItMineEnabled(member: { kidMakeItMine?: boolean }): boolean {
  return member.kidMakeItMine !== false;
}

export function kidCalendarScope(member: { kidCalendarScope?: unknown }): KidCalendarScope {
  return member.kidCalendarScope === 'all' ? 'all' : 'mine';
}

export function normalizeKidBuddy(value: unknown): KidBuddyId {
  if (KID_BUDDIES.includes(value as KidBuddyId)) return value as KidBuddyId;
  if (typeof value === 'string' && LEGACY_BUDDY[value]) return LEGACY_BUDDY[value];
  return 'beam';
}

export function normalizeKidCelebration(value: unknown): KidCelebrationIntensity {
  return value === 'calm' || value === 'party' ? value : 'normal';
}

export function normalizeSavingsGoal(value: unknown): KidSavingsGoal | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as { name?: unknown; amount_cents?: unknown; image?: unknown };
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const amount = typeof raw.amount_cents === 'number' ? raw.amount_cents : Number(raw.amount_cents);
  if (!name || !Number.isFinite(amount) || amount <= 0) return undefined;
  const image = typeof raw.image === 'string' && raw.image ? raw.image : undefined;
  return { name, amount_cents: Math.round(amount), image };
}

/** Stars in the jar. One star per $0.50, capped so the picture stays readable. */
export function coinCount(cents: number): number {
  if (!Number.isFinite(cents) || cents <= 0) return 0;
  return Math.min(8, Math.max(1, Math.round(cents / 50)));
}

export function ownCalendarIds(member: FamilyMember): Set<string> {
  const ids = new Set<string>();
  if (member.calendar_entity) ids.add(member.calendar_entity);
  for (const id of member.additional_calendar_entities ?? []) {
    if (id) ids.add(id);
  }
  return ids;
}

export function isFamilyEvent(event: Pick<CalendarEvent, 'calendarId' | 'calendarName'>): boolean {
  return /family/i.test(event.calendarName) || /family/i.test(event.calendarId);
}

export function kidSeesEvent(
  event: Pick<CalendarEvent, 'calendarId' | 'calendarName'>,
  member: FamilyMember,
  scope: KidCalendarScope,
): boolean {
  if (scope === 'all') return true;
  return ownCalendarIds(member).has(event.calendarId) || isFamilyEvent(event);
}

export function occursOn(event: CalendarEvent, day: Date): boolean {
  const dayStart = startOfDay(day).getTime();
  const next = addDays(startOfDay(day), 1).getTime();
  const start = parseISO(event.start).getTime();
  if (Number.isNaN(start)) return false;
  let end = parseISO(event.end).getTime();
  if (Number.isNaN(end) || end <= start) end = start + 1;
  return start < next && end > dayStart;
}

/** Next timed event that still matters. All-day events wait behind a clock time. */
export function nextUpEvent(events: CalendarEvent[], now: Date): CalendarEvent | null {
  const today = events.filter((event) => occursOn(event, now));
  const timed = today
    .filter((event) => !event.allDay && parseISO(event.end).getTime() > now.getTime())
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  const upcoming = timed.find((event) => parseISO(event.start).getTime() >= now.getTime());
  if (upcoming) return upcoming;
  if (timed[0]) return timed[0];
  const allDay = today.find((event) => event.allDay);
  return allDay ?? null;
}

const COAT = /rain|snow|hail|pour|sleet|thunder|lightning|cold/i;
const SHORTS_OK = /sun|clear|partly|fair|wind/i;

export function weatherHint(weather: WeatherData | null | undefined): KidWeatherHint | null {
  if (!weather || !Number.isFinite(weather.temperature)) return null;
  const unit = weather.temperatureUnit || '';
  const fahrenheit = /c/i.test(unit) && !/f/i.test(unit)
    ? weather.temperature * 9 / 5 + 32
    : weather.temperature;
  const condition = weather.condition || '';
  if (COAT.test(condition)) return 'rain';
  if (fahrenheit < 50) return 'coat';
  if (fahrenheit >= 75 && SHORTS_OK.test(condition)) return 'shorts';
  if (SHORTS_OK.test(condition)) return 'sun';
  return null;
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const n = parseInt(match[1], 16);
  const r = channel((n >> 16) & 255);
  const g = channel((n >> 8) & 255);
  const b = channel(n & 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foreground: string, background: string): number {
  const fg = relativeLuminance(foreground);
  const bg = relativeLuminance(background);
  if (fg == null || bg == null) return 1;
  const lighter = Math.max(fg, bg);
  const darker = Math.min(fg, bg);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Ink that meets WCAG AA for large bold text (3:1) on this fill, preferring 4.5:1. */
export function inkOn(fill: string): '#111111' | '#ffffff' {
  const black = contrastRatio('#111111', fill);
  const white = contrastRatio('#ffffff', fill);
  if (black >= 4.5 && black >= white) return '#111111';
  if (white >= 4.5 && white > black) return '#ffffff';
  return black >= white ? '#111111' : '#ffffff';
}

export function memberFillsMeetContrast(colors: readonly string[] = MEMBER_COLORS): boolean {
  return colors.every((color) => {
    const ink = inkOn(color);
    return contrastRatio(ink, color) >= 3;
  });
}

export function formatDueClock(dueBy: string | undefined, timeFormat: '12h' | '24h'): string | null {
  if (!dueBy) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(dueBy.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = match[2];
  if (hours > 23 || Number(minutes) > 59) return null;
  if (timeFormat === '24h') return `${String(hours).padStart(2, '0')}:${minutes}`;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  return `${hour12}:${minutes} ${suffix}`;
}

export function pictureGlyph(icon: string | undefined, name: string): string {
  const trimmed = icon?.trim();
  if (trimmed) return trimmed;
  const first = Array.from(name.trim())[0];
  return first || '★';
}

const KID_PHOTO_ID = /^[a-f0-9]{16}$/;
const KID_PHOTO_DATA = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

/**
 * A stored photo is a server id or a same-origin image data URL. Anything else is dropped.
 * This is the path or data URL only. Rendering uses kidPhotoImageUrl, which
 * points a native app at the paired server.
 */
export function kidPhotoSrc(photo: string | undefined): string | undefined {
  if (!photo) return undefined;
  const value = photo.trim();
  if (KID_PHOTO_ID.test(value)) return `/beacon-data/kid-photo/${value}`;
  if (KID_PHOTO_DATA.test(value)) return value;
  const local = /^\/beacon-data\/kid-photo\/([a-f0-9]{16})$/.exec(value);
  if (local) return `/beacon-data/kid-photo/${local[1]}`;
  return undefined;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
