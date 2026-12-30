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

export type HostPolicy = (url: string) => URL;
