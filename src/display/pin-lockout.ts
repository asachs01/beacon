import type { I18nValue } from '../i18n';
import type { PinLockout } from './hidden-gesture';

/** Names the wait in minutes, or "in a moment" when it is under a minute or unknown. */
export function pinLockoutMessage({ retryAfter = 0 }: PinLockout, t: I18nValue['t']): string {
  return retryAfter >= 60
    ? t('pairing.locked', { minutes: Math.ceil(retryAfter / 60) })
    : t('gesture.pinLocked');
}
