export const GOOGLE_CALENDAR_ID_PREFIX = 'google:';
export const MICROSOFT_CALENDAR_ID_PREFIX = 'microsoft:';
export const ICLOUD_CALENDAR_ID_PREFIX = 'icloud:';

export type DirectProvider = 'google' | 'microsoft' | 'icloud';

export function isGoogleCalendarId(id: string): boolean {
  return id.startsWith(GOOGLE_CALENDAR_ID_PREFIX);
}
export function isMicrosoftCalendarId(id: string): boolean {
  return id.startsWith(MICROSOFT_CALENDAR_ID_PREFIX);
}
export function isIcloudCalendarId(id: string): boolean {
  return id.startsWith(ICLOUD_CALENDAR_ID_PREFIX);
}
export function isDirectCalendarId(id: string): boolean {
  return isGoogleCalendarId(id) || isMicrosoftCalendarId(id) || isIcloudCalendarId(id);
}

export function toDirectCalendarId(provider: DirectProvider, nativeId: string): string {
  if (provider === 'google') return `${GOOGLE_CALENDAR_ID_PREFIX}${nativeId}`;
  if (provider === 'microsoft') return `${MICROSOFT_CALENDAR_ID_PREFIX}${nativeId}`;
  return `${ICLOUD_CALENDAR_ID_PREFIX}${nativeId}`;
}

export function nativeIdFromDirectCalendarId(calendarId: string): string | null {
  for (const prefix of [GOOGLE_CALENDAR_ID_PREFIX, MICROSOFT_CALENDAR_ID_PREFIX, ICLOUD_CALENDAR_ID_PREFIX]) {
    if (calendarId.startsWith(prefix)) {
      const rest = calendarId.slice(prefix.length);
      return rest || null;
    }
  }
  return null;
}

export function providerFromCalendarId(calendarId: string): DirectProvider | null {
  if (isGoogleCalendarId(calendarId)) return 'google';
  if (isMicrosoftCalendarId(calendarId)) return 'microsoft';
  if (isIcloudCalendarId(calendarId)) return 'icloud';
  return null;
}

export function isDirectCalendarEvent(event: { calendarId: string; sourceKind?: string }): boolean {
  return event.sourceKind === 'google'
    || event.sourceKind === 'microsoft'
    || event.sourceKind === 'icloud'
    || isDirectCalendarId(event.calendarId);
}
