/**
 * On-device standalone mode: Beacon runs entirely on this tablet with no
 * Beacon server and no Home Assistant. Data stays in localStorage / IndexedDB.
 */

export const ON_DEVICE_FLAG = 'beacon-on-device-mode';

/** True after the user chose "Use on this device (no server)". */
export function isOnDeviceMode(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(ON_DEVICE_FLAG) === '1';
}

/** Mark this install as on-device. Callers clear server connections, seed, then reload. */
export function enterOnDeviceMode(): void {
  localStorage.setItem(ON_DEVICE_FLAG, '1');
}

/** Leave on-device mode and return to the connection choice on the next load. */
export function exitOnDeviceMode(): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(ON_DEVICE_FLAG);
}
