/** Open-Meteo attribution required by the CC BY 4.0 free API terms. */
export const OPEN_METEO_HOME_URL = 'https://open-meteo.com/';

/**
 * Round a geocoder coordinate before sending it to Open-Meteo.
 * One decimal place is ~10 km and matches approximate-location disclosure.
 */
export function roundOpenMeteoCoordinate(value: number): number {
  if (!Number.isFinite(value)) return value;
  return Math.round(value * 10) / 10;
}
