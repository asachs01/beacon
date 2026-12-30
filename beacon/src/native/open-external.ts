import { Capacitor } from '@capacitor/core';

/**
 * Open an https URL outside the Capacitor WebView.
 * On native, Capacitor hands target=_blank https navigations to the system
 * browser (see RemoteShellPolicy DEFER). On web, the same anchor pattern is used.
 */
export function openExternalUrl(url: string): void {
  if (typeof document === 'undefined') return;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;

  const anchor = document.createElement('a');
  anchor.href = parsed.toString();
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  // Capacitor treats this as an external navigation on native shells.
  if (Capacitor.isNativePlatform()) {
    anchor.setAttribute('data-beacon-external', '1');
  }
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
