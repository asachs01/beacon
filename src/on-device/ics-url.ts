/**
 * Validate external ICS feed URLs. Only http(s) are allowed so javascript:,
 * file:, data:, and other schemes cannot be stored or fetched.
 */
export function isValidIcsFeedUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'https:' && protocol !== 'http:') return false;
  if (!parsed.hostname) return false;
  return true;
}
