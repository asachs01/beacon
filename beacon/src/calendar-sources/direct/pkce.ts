/** PKCE helpers for public-client OAuth. */

function base64Url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function randomUrlSafe(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return base64Url(buf);
}

export async function pkceChallengeS256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(digest);
}

export function buildAuthorizeUrl(opts: {
  authorizeEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  challenge: string;
  extra?: Record<string, string>;
}): string {
  const url = new URL(opts.authorizeEndpoint);
  url.searchParams.set('client_id', opts.clientId);
  url.searchParams.set('redirect_uri', opts.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', opts.scopes.join(' '));
  url.searchParams.set('state', opts.state);
  url.searchParams.set('code_challenge', opts.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (opts.extra) {
    for (const [k, v] of Object.entries(opts.extra)) url.searchParams.set(k, v);
  }
  return url.toString();
}

export function parseOAuthRedirect(url: string): { code?: string; state?: string; error?: string } {
  try {
    const parsed = new URL(url);
    const params = parsed.searchParams;
    // Custom schemes sometimes put query on the path; URL still parses search.
    return {
      code: params.get('code') || undefined,
      state: params.get('state') || undefined,
      error: params.get('error') || undefined,
    };
  } catch {
    return {};
  }
}

/**
 * True when `url` is a callback for `redirectUri`. Query and fragment are
 * ignored. Percent-encoding is normalized so Android can deliver the
 * Microsoft hash path decoded (`/` and `=`).
 */
export function oauthRedirectMatches(url: string, redirectUri: string): boolean {
  const incoming = canonicalizeOauthRedirect(url);
  const expected = canonicalizeOauthRedirect(redirectUri);
  return incoming !== null && incoming === expected;
}

function canonicalizeOauthRedirect(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    parsed.search = '';
    parsed.hash = '';
    let href = parsed.href;
    try {
      href = decodeURIComponent(href);
    } catch {
      /* keep the encoded form when a stray % is present */
    }
    return href.replace(/\/$/, '');
  } catch {
    return null;
  }
}
