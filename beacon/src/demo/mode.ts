import { installDemo } from './install';

/**
 * Runtime / screenshot demo mode.
 *
 * - `VITE_DEMO=true` is the docs screenshot build (`vite build --mode demo`).
 * - `beacon-runtime-demo` is set when a native user taps **Try Demo** on the
 *   landing or pairing screen so App Review can explore Beacon without a
 *   Home Assistant / Beacon server.
 */
export const RUNTIME_DEMO_FLAG = 'beacon-runtime-demo';

/** True for the screenshot build or after the user enters Try Demo. */
export function isDemoMode(): boolean {
  if (import.meta.env.VITE_DEMO === 'true') return true;
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(RUNTIME_DEMO_FLAG) === '1';
}

/**
 * Seed fictional family data and mark this install as demo. Callers should
 * clear any stored server connection first, then reload.
 */
export function enterDemoMode(): void {
  installDemo();
  localStorage.setItem(RUNTIME_DEMO_FLAG, '1');
}

/** Leave Try Demo and return to the connection choice on the next load. */
export function exitDemoMode(): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(RUNTIME_DEMO_FLAG);
}
