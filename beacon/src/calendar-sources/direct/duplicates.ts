import type { CalendarInfo } from '../../types';

/**
 * True when a direct-sign-in calendar looks like an OS calendar already
 * synced to the device (same account email or overlapping calendar name).
 */
export function looksLikeDeviceDuplicate(
  remote: Pick<CalendarInfo, 'name' | 'accountLabel'>,
  deviceCalendars: Array<Pick<CalendarInfo, 'name' | 'accountLabel'>>,
): boolean {
  const remoteName = remote.name.trim().toLowerCase();
  const remoteAccount = (remote.accountLabel || '').trim().toLowerCase();
  for (const device of deviceCalendars) {
    const deviceAccount = (device.accountLabel || '').trim().toLowerCase();
    const deviceName = device.name.trim().toLowerCase();
    if (remoteAccount && deviceAccount && remoteAccount === deviceAccount) return true;
    if (remoteName && deviceName && remoteName === deviceName) return true;
  }
  return false;
}

export function duplicateWarningNeeded(opts: {
  deviceEnabled: boolean;
  deviceCalendars: Array<Pick<CalendarInfo, 'name' | 'accountLabel'>>;
  remoteCalendars: Array<Pick<CalendarInfo, 'name' | 'accountLabel'>>;
}): boolean {
  if (!opts.deviceEnabled || opts.deviceCalendars.length === 0) return false;
  return opts.remoteCalendars.some((remote) => looksLikeDeviceDuplicate(remote, opts.deviceCalendars));
}
