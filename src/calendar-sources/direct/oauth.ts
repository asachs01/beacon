/**
 * PKCE public-client OAuth using the system browser (Capacitor Browser).
 * Tokens stay in the credential vault.
 */

import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { requestAllowlisted } from './http';
import { assertGoogleApiUrl, assertMicrosoftApiUrl } from './hosts';
import { buildAuthorizeUrl, oauthRedirectMatches, parseOAuthRedirect, pkceChallengeS256, randomUrlSafe } from './pkce';
import { vaultGet, vaultRemove, vaultSet, type DirectSecretKey } from './vault';
import { redactSecrets } from './redact';
import {
  GOOGLE_PHOTOS_SCOPES,
  GOOGLE_SCOPES,
  MICROSOFT_PHOTOS_SCOPES,
  MICROSOFT_SCOPES,
  googleClientIdForPlatform,
  googleRedirectUri,
  microsoftClientId,
  microsoftRedirectUri,
} from './config';

export type OAuthSlot = 'google' | 'microsoft' | 'google-photos' | 'microsoft-photos';

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}

type BrowserOpener = (url: string) => Promise<void>;
type UrlWaiter = (timeoutMs: number, redirectUri: string) => Promise<string>;

let openBrowser: BrowserOpener = async (url) => {
  await Browser.open({ url, presentationStyle: 'popover' });
};
let waitForRedirect: UrlWaiter = defaultWaitForRedirect;
let oauthRuntimeInjected = false;
/** True while the in-process browser wait owns the redirect. */
let signInWaiting = false;
let finishChain: Promise<void> = Promise.resolve();

export function setOAuthRuntimeForTests(opts: { open?: BrowserOpener; wait?: UrlWaiter } | null): void {
  if (!opts) {
    openBrowser = async (url) => {
      await Browser.open({ url, presentationStyle: 'popover' });
    };
    waitForRedirect = defaultWaitForRedirect;
    oauthRuntimeInjected = false;
    return;
  }
  oauthRuntimeInjected = true;
  if (opts.open) openBrowser = opts.open;
  if (opts.wait) waitForRedirect = opts.wait;
}

function defaultWaitForRedirect(timeoutMs: number, redirectUri: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let handle: { remove: () => Promise<void> } | undefined;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void handle?.remove();
      reject(new Error('oauth_timeout'));
    }, timeoutMs);
    void App.addListener('appUrlOpen', (event) => {
      // Ignore other deep links (app links, leftover launch URLs). Keep waiting
      // for the registered redirect so an unrelated open does not abort sign-in.
      if (!oauthRedirectMatches(event.url, redirectUri)) return;
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void handle?.remove();
      resolve(event.url);
    }).then((h) => {
      handle = h;
      if (settled) void h.remove();
    });
  });
}

async function exchangeCode(opts: {
  tokenUrl: string;
  policy: typeof assertGoogleApiUrl;
  clientId: string;
  redirectUri: string;
  code: string;
  verifier: string;
}): Promise<TokenSet> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    code: opts.code,
    code_verifier: opts.verifier,
  });
  const res = await requestAllowlisted(
    {
      url: opts.tokenUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      data: body.toString(),
    },
    opts.policy,
  );
  if (res.status < 200 || res.status >= 300) {
    throw new Error('oauth_token_exchange_failed');
  }
  return parseTokenResponse(res.data);
}

function parseTokenResponse(raw: string): TokenSet {
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error('oauth_token_parse_failed');
  }
  const access = typeof json.access_token === 'string' ? json.access_token : '';
  if (!access) throw new Error('oauth_missing_access_token');
  const expiresIn = typeof json.expires_in === 'number' ? json.expires_in : 3600;
  return {
    accessToken: access,
    refreshToken: typeof json.refresh_token === 'string' ? json.refresh_token : undefined,
    expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
  };
}

function slotPrefix(slot: OAuthSlot): 'google' | 'microsoft' | 'google.photos' | 'microsoft.photos' {
  if (slot === 'google-photos') return 'google.photos';
  if (slot === 'microsoft-photos') return 'microsoft.photos';
  return slot;
}

function slotFamily(slot: OAuthSlot): 'google' | 'microsoft' {
  return slot === 'microsoft' || slot === 'microsoft-photos' ? 'microsoft' : 'google';
}

async function persistTokens(
  slot: OAuthSlot,
  tokens: TokenSet,
): Promise<void> {
  const prefix = slotPrefix(slot);
  const accessKey = `${prefix}.access` as DirectSecretKey;
  const refreshKey = `${prefix}.refresh` as DirectSecretKey;
  const expiryKey = `${prefix}.expiry` as DirectSecretKey;
  await vaultSet(accessKey, tokens.accessToken);
  await vaultSet(expiryKey, String(tokens.expiresAt));
  if (tokens.refreshToken) await vaultSet(refreshKey, tokens.refreshToken);
}

async function refreshTokens(
  slot: OAuthSlot,
): Promise<TokenSet> {
  const prefix = slotPrefix(slot);
  const family = slotFamily(slot);
  const refresh = await vaultGet(`${prefix}.refresh` as DirectSecretKey);
  if (!refresh) throw new Error('oauth_reconnect_required');
  const clientId = family === 'google' ? googleClientIdForPlatform() : microsoftClientId();
  const tokenUrl = family === 'google'
    ? 'https://oauth2.googleapis.com/token'
    : 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
  const policy = family === 'google' ? assertGoogleApiUrl : assertMicrosoftApiUrl;
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: refresh,
  });
  const res = await requestAllowlisted(
    {
      url: tokenUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      data: body.toString(),
    },
    policy,
  );
  if (res.status === 400 || res.status === 401) throw new Error('oauth_reconnect_required');
  if (res.status < 200 || res.status >= 300) throw new Error('oauth_refresh_failed');
  const tokens = parseTokenResponse(res.data);
  if (!tokens.refreshToken) tokens.refreshToken = refresh;
  await persistTokens(slot, tokens);
  return tokens;
}

export async function getValidAccessToken(slot: OAuthSlot): Promise<string> {
  const prefix = slotPrefix(slot);
  const access = await vaultGet(`${prefix}.access` as DirectSecretKey);
  const expiryRaw = await vaultGet(`${prefix}.expiry` as DirectSecretKey);
  const expiry = expiryRaw ? Number(expiryRaw) : 0;
  if (access && expiry > Date.now()) return access;
  const refreshed = await refreshTokens(slot);
  return refreshed.accessToken;
}

async function runPkce(opts: {
  provider: OAuthSlot;
  clientId: string;
  redirectUri: string;
  authorizeEndpoint: string;
  tokenUrl: string;
  scopes: readonly string[];
  policy: typeof assertGoogleApiUrl;
  extra?: Record<string, string>;
}): Promise<void> {
  if (!oauthRuntimeInjected && !Capacitor.isNativePlatform()) {
    throw new Error('oauth_native_required');
  }
  const verifier = randomUrlSafe(32);
  const challenge = await pkceChallengeS256(verifier);
  const state = randomUrlSafe(16);
  // Persist PKCE before the browser opens. A cold start delivers the redirect
  // through Capacitor's launch URL, including the UIScene path that forwards
  // scene open-URL callbacks into the App plugin.
  await vaultSet('oauth.pending', JSON.stringify({
    provider: opts.provider,
    verifier,
    state,
    redirectUri: opts.redirectUri,
    createdAt: Date.now(),
  }));
  const url = buildAuthorizeUrl({
    authorizeEndpoint: opts.authorizeEndpoint,
    clientId: opts.clientId,
    redirectUri: opts.redirectUri,
    scopes: [...opts.scopes],
    state,
    challenge,
    extra: opts.extra,
  });
  signInWaiting = true;
  try {
    const pending = waitForRedirect(180_000, opts.redirectUri);
    await openBrowser(url);
    const redirected = await pending;
    try {
      await Browser.close();
    } catch {
      /* already closed */
    }
    await finishPendingRedirect(redirected);
  } finally {
    signInWaiting = false;
  }
}

interface PendingOAuth {
  provider: OAuthSlot;
  verifier: string;
  state: string;
  redirectUri: string;
  createdAt: number;
}

function isOAuthSlot(value: unknown): value is OAuthSlot {
  return value === 'google' || value === 'microsoft' || value === 'google-photos' || value === 'microsoft-photos';
}

async function readPending(): Promise<PendingOAuth | null> {
  const raw = await vaultGet('oauth.pending');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingOAuth;
    if (!isOAuthSlot(parsed.provider)) return null;
    if (!parsed.verifier || !parsed.state || !parsed.redirectUri) return null;
    if (Date.now() - parsed.createdAt > 10 * 60 * 1000) {
      await vaultRemove('oauth.pending');
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function finishPendingRedirect(redirected: string): Promise<void> {
  const run = finishChain.then(() => finishPendingRedirectNow(redirected));
  finishChain = run.then(() => undefined, () => undefined);
  await run;
}

async function finishPendingRedirectNow(redirected: string): Promise<void> {
  const pending = await readPending();
  if (!pending) throw new Error('oauth_no_pending');
  // A mismatched URL is not this sign-in. Leave the stored PKCE verifier alone.
  if (!oauthRedirectMatches(redirected, pending.redirectUri)) {
    throw new Error('oauth_redirect_mismatch');
  }
  const parsed = parseOAuthRedirect(redirected);
  if (parsed.error) {
    await vaultRemove('oauth.pending');
    throw new Error(redactSecrets(`oauth_${parsed.error}`));
  }
  if (!parsed.code || parsed.state !== pending.state) {
    await vaultRemove('oauth.pending');
    throw new Error('oauth_state_mismatch');
  }
  const family = slotFamily(pending.provider);
  const clientId = family === 'google' ? googleClientIdForPlatform() : microsoftClientId();
  const tokenUrl = family === 'google'
    ? 'https://oauth2.googleapis.com/token'
    : 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
  const policy = family === 'google' ? assertGoogleApiUrl : assertMicrosoftApiUrl;
  try {
    const tokens = await exchangeCode({
      tokenUrl,
      policy,
      clientId,
      redirectUri: pending.redirectUri,
      code: parsed.code,
      verifier: pending.verifier,
    });
    await persistTokens(pending.provider, tokens);
  } finally {
    await vaultRemove('oauth.pending');
  }
}

/**
 * Finish a PKCE sign-in after the process was killed and relaunched by the
 * OAuth redirect. Uses the Capacitor App launch URL, which UIScene delivers
 * through the same App plugin callback as the legacy AppDelegate open-URL path.
 */
export async function resumePendingOAuth(launchUrl?: string | null): Promise<boolean> {
  if (signInWaiting) return false;
  const pending = await readPending();
  if (!pending) return false;
  let url = launchUrl ?? null;
  if (!url && !oauthRuntimeInjected && Capacitor.isNativePlatform()) {
    // Capacitor stores the cold-start URL on ApplicationDelegateProxy.lastURL.
    // UIScene builds (PR #408) forward scene open-URL callbacks into that same
    // proxy, and the App plugin also emits appUrlOpen with retainUntilConsumed.
    const launch = await App.getLaunchUrl();
    url = launch?.url ?? null;
  }
  if (!url) return false;
  if (!oauthRedirectMatches(url, pending.redirectUri)) return false;
  const parsed = parseOAuthRedirect(url);
  if (!parsed.code && !parsed.error) return false;
  try {
    await finishPendingRedirect(url);
  } catch (err) {
    if (err instanceof Error && (err.message === 'oauth_no_pending' || err.message === 'oauth_redirect_mismatch')) {
      return false;
    }
    throw err;
  }
  return true;
}

export async function signInGoogle(): Promise<void> {
  const clientId = googleClientIdForPlatform();
  const redirectUri = googleRedirectUri();
  if (!clientId || !redirectUri) throw new Error('google_not_configured');
  await runPkce({
    provider: 'google',
    clientId,
    redirectUri,
    authorizeEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scopes: GOOGLE_SCOPES,
    policy: assertGoogleApiUrl,
    extra: { access_type: 'offline', prompt: 'consent' },
  });
}

export async function signInMicrosoft(): Promise<void> {
  const clientId = microsoftClientId();
  if (!clientId) throw new Error('microsoft_not_configured');
  await runPkce({
    provider: 'microsoft',
    clientId,
    redirectUri: microsoftRedirectUri(),
    authorizeEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scopes: MICROSOFT_SCOPES,
    policy: assertMicrosoftApiUrl,
  });
}

export async function signInGooglePhotos(): Promise<void> {
  const clientId = googleClientIdForPlatform();
  const redirectUri = googleRedirectUri();
  if (!clientId || !redirectUri) throw new Error('google_not_configured');
  await runPkce({
    provider: 'google-photos',
    clientId,
    redirectUri,
    authorizeEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scopes: GOOGLE_PHOTOS_SCOPES,
    policy: assertGoogleApiUrl,
    extra: { access_type: 'offline', prompt: 'consent' },
  });
}

export async function signInMicrosoftPhotos(): Promise<void> {
  const clientId = microsoftClientId();
  if (!clientId) throw new Error('microsoft_not_configured');
  await runPkce({
    provider: 'microsoft-photos',
    clientId,
    redirectUri: microsoftRedirectUri(),
    authorizeEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scopes: MICROSOFT_PHOTOS_SCOPES,
    policy: assertMicrosoftApiUrl,
  });
}

export async function disconnectPhotoSlot(slot: 'google-photos' | 'microsoft-photos'): Promise<void> {
  const prefix = slotPrefix(slot);
  await vaultRemove(`${prefix}.access` as DirectSecretKey);
  await vaultRemove(`${prefix}.refresh` as DirectSecretKey);
  await vaultRemove(`${prefix}.expiry` as DirectSecretKey);
}
