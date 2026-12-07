/** Shared environment detection helpers for HA add-on context */

import { getAddonBaseUrl } from '../api/addon-connection';

/**
 * Is this talking to a Beacon server?
 * True when the add-on injected runtime config, and when the native app
 * has stored an add-on base URL.
 */
export function isAddOn(): boolean {
  return !!window.__BEACON_CONFIG__ || getAddonBaseUrl() !== null;
}

/** Are we running inside HA's ingress proxy? */
export function isIngress(): boolean {
  return window.location.pathname.includes('/ingress/') || (window !== window.parent);
}

/**
 * Base for Beacon API calls.
 * Native add-on mode: the stored absolute add-on URL.
 * Ingress: the ingress path prefix.
 * Otherwise: empty, so callers stay on this origin.
 */
export function getIngressBasePath(): string {
  const addon = getAddonBaseUrl();
  if (addon) return addon.replace(/\/$/, '');
  if (window.__BEACON_CONFIG__) {
    return window.location.pathname.replace(/\/$/, '');
  }
  return '';
}
