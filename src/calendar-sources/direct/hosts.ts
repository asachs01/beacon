/** Host allowlists. Credentials may only be sent to these HTTPS hosts. */

export const APPLE_CALDAV_HOST_RE = /^(?:caldav\.icloud\.com|p\d+-caldav\.icloud\.com)$/i;

export const GOOGLE_API_HOSTS = new Set([
  'www.googleapis.com',
  'oauth2.googleapis.com',
  'accounts.google.com',
]);

export const MICROSOFT_API_HOSTS = new Set([
  'graph.microsoft.com',
  'login.microsoftonline.com',
]);

export function parseHttpsUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('invalid_url');
  }
  if (parsed.protocol !== 'https:') throw new Error('https_required');
  if (parsed.username || parsed.password) throw new Error('userinfo_forbidden');
  return parsed;
}

export function isAppleCalDavHost(hostname: string): boolean {
  return APPLE_CALDAV_HOST_RE.test(hostname);
}

export function assertAppleCalDavUrl(url: string): URL {
  const parsed = parseHttpsUrl(url);
  if (!isAppleCalDavHost(parsed.hostname)) {
    throw new Error('caldav_host_not_allowed');
  }
  return parsed;
}

export function assertGoogleApiUrl(url: string): URL {
  const parsed = parseHttpsUrl(url);
  if (!GOOGLE_API_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error('google_host_not_allowed');
  }
  return parsed;
}

export function assertMicrosoftApiUrl(url: string): URL {
  const parsed = parseHttpsUrl(url);
  if (!MICROSOFT_API_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error('microsoft_host_not_allowed');
  }
  return parsed;
}

/** Bearer-authenticated Graph JSON. Login and OneDrive CDNs never receive this token. */
export function assertMicrosoftGraphUrl(url: string): URL {
  const parsed = parseHttpsUrl(url);
  if (parsed.hostname.toLowerCase() !== 'graph.microsoft.com') {
    throw new Error('microsoft_host_not_allowed');
  }
  return parsed;
}

export function isGooglePhotoHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (GOOGLE_API_HOSTS.has(host) || host === 'photospicker.googleapis.com') return true;
  return host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com');
}

export function assertGooglePhotoUrl(url: string): URL {
  const parsed = parseHttpsUrl(url);
  if (!isGooglePhotoHost(parsed.hostname)) throw new Error('google_photo_host_not_allowed');
  return parsed;
}

/** Preauthenticated OneDrive / SharePoint download hosts (never get the bearer token). */
const MICROSOFT_PHOTO_DOWNLOAD_SUFFIXES = [
  '1drv.com',
  'microsoftpersonalcontent.com',
  'onedrive.com',
  'sharepoint.com',
  'sharepoint-df.com',
  'sharepoint.us',
  'sharepoint-df.us',
  'storage.live.com',
] as const;

function hostOrSuffix(host: string, allowed: string): boolean {
  return host === allowed || host.endsWith(`.${allowed}`);
}

export function isMicrosoftPhotoHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (MICROSOFT_API_HOSTS.has(host)) return true;
  // Exact personal OneDrive web host — not a blanket *.live.com allowlist.
  if (host === 'onedrive.live.com') return true;
  return MICROSOFT_PHOTO_DOWNLOAD_SUFFIXES.some((suffix) => hostOrSuffix(host, suffix));
}

export function assertMicrosoftPhotoUrl(url: string): URL {
  const parsed = parseHttpsUrl(url);
  if (!isMicrosoftPhotoHost(parsed.hostname)) throw new Error('microsoft_photo_host_not_allowed');
  return parsed;
}

/** Graph download redirects land on a preauthenticated file host. Drop the bearer token there. */
export function microsoftPhotoRedirectHeaders(
  nextUrl: string,
  headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!headers) return headers;
  try {
    const host = new URL(nextUrl).hostname.toLowerCase();
    if (MICROSOFT_API_HOSTS.has(host)) return headers;
  } catch {
    return headers;
  }
  const next = { ...headers };
  delete next.Authorization;
  delete next.authorization;
  return next;
}

export type HostPolicy = (url: string) => URL;
