/** Browser URL for the add-on / standalone server websocket bridge. */
export function proxiedHaSocketUrl(
  location: { protocol: string; host: string },
  basePath: string,
): string {
  const base = basePath.replace(/\/$/, '');
  if (/^https?:\/\//i.test(base)) {
    const parsed = new URL(base);
    const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
    return `${proto}//${parsed.host}${path}/beacon-ws/ha`;
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}${base}/beacon-ws/ha`;
}
