/**
 * Build-time gates for direct calendar providers.
 * Empty OAuth client IDs keep Google / Microsoft hidden.
 * iCloud stays off unless VITE_DIRECT_ICLOUD is explicitly enabled
 * (TestFlight builds only today).
 * Never invent OAuth IDs — they come from Google Cloud / Entra after registration.
 */

import { Capacitor } from '@capacitor/core';

export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

export const MICROSOFT_SCOPES = [
  'Calendars.ReadWrite',
  'offline_access',
  'openid',
  'profile',
] as const;

export const GOOGLE_PHOTOS_SCOPES = [
  'https://www.googleapis.com/auth/photospicker.mediaitems.readonly',
] as const;

export const MICROSOFT_PHOTOS_SCOPES = [
  'Files.Read',
  'offline_access',
  'openid',
  'profile',
] as const;

export const MICROSOFT_IOS_REDIRECT = 'msauth.com.sachshaus.beacon://auth';
export const MICROSOFT_ANDROID_REDIRECT =
  'msauth://com.sachshaus.beacon/Rbr%2FJD33udLd8qhC7hjOCA0uSl0%3D';

function env(name: keyof ImportMetaEnv): string {
  const value = import.meta.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

/** True for "1", "true", "yes", "on" (case-insensitive). Empty / other values are off. */
export function envFlagEnabled(name: keyof ImportMetaEnv): boolean {
  const value = env(name).toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

/** Google reversed-client-id scheme: 123-abc.apps.googleusercontent.com → com.googleusercontent.apps.123-abc */
export function googleReversedClientScheme(clientId: string): string | null {
  const trimmed = clientId.trim();
  const suffix = '.apps.googleusercontent.com';
  if (!trimmed.endsWith(suffix)) return null;
  const prefix = trimmed.slice(0, -suffix.length);
  if (!prefix) return null;
  return `com.googleusercontent.apps.${prefix}`;
}

export function googleClientIdForPlatform(platform = Capacitor.getPlatform()): string {
  if (platform === 'ios') return env('VITE_GOOGLE_IOS_CLIENT_ID');
  if (platform === 'android') return env('VITE_GOOGLE_ANDROID_CLIENT_ID');
  return '';
}

export function microsoftClientId(): string {
  return env('VITE_MICROSOFT_CLIENT_ID');
}

/** iCloud CalDAV sign-in. Off by default; enable only for gated builds (TestFlight). */
export function isIcloudSignInConfigured(): boolean {
  return envFlagEnabled('VITE_DIRECT_ICLOUD');
}

export function isGoogleSignInConfigured(platform = Capacitor.getPlatform()): boolean {
  const id = googleClientIdForPlatform(platform);
  return !!id && !!googleReversedClientScheme(id);
}

export function isMicrosoftSignInConfigured(): boolean {
  return !!microsoftClientId();
}

/** Any direct calendar provider this build can show. */
export function isAnyDirectCalendarProviderConfigured(platform = Capacitor.getPlatform()): boolean {
  return (
    isIcloudSignInConfigured()
    || isGoogleSignInConfigured(platform)
    || isMicrosoftSignInConfigured()
  );
}

export function googleRedirectUri(platform = Capacitor.getPlatform()): string | null {
  const scheme = googleReversedClientScheme(googleClientIdForPlatform(platform));
  if (!scheme) return null;
  return `${scheme}:/oauth2redirect`;
}

export function microsoftRedirectUri(platform = Capacitor.getPlatform()): string {
  return platform === 'android' ? MICROSOFT_ANDROID_REDIRECT : MICROSOFT_IOS_REDIRECT;
}
