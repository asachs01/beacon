import type { TranslationKey } from '../i18n';
import type { WeatherData } from '../types';

/** Maps HA weather conditions to translation keys */
const WEATHER_CONDITION_KEYS: Record<string, TranslationKey> = {
  'clear-night': 'weather.condition.clearNight',
  cloudy: 'weather.condition.cloudy',
  fog: 'weather.condition.fog',
  hail: 'weather.condition.hail',
  lightning: 'weather.condition.lightning',
  'lightning-rainy': 'weather.condition.lightningRainy',
  partlycloudy: 'weather.condition.partlyCloudy',
  pouring: 'weather.condition.pouring',
  rainy: 'weather.condition.rainy',
  snowy: 'weather.condition.snowy',
  'snowy-rainy': 'weather.condition.snowyRainy',
  sunny: 'weather.condition.sunny',
  windy: 'weather.condition.windy',
  'windy-variant': 'weather.condition.windyVariant',
  exceptional: 'weather.condition.exceptional',
};

/**
 * Overlay / chip weather copy: temperature + condition label only.
 * Icons are Lucide via WeatherGlyph — do not embed emoji here.
 */
export function photoWeatherText(weather: WeatherData | null, t: (key: TranslationKey) => string): string | undefined {
  if (!weather || !Number.isFinite(weather.temperature)) return;
  const condition = weather.condition?.trim();
  const unit = weather.temperatureUnit?.replace('°', '').trim();
  if (!unit || !condition || condition === 'unavailable' || condition === 'unknown') return;
  return `${Math.round(weather.temperature)}°${unit} ${conditionLabel(condition, t)}`;
}

export function conditionLabel(condition: string, t: (key: TranslationKey) => string): string {
  const key = WEATHER_CONDITION_KEYS[condition];
  if (key) return t(key);
  return condition
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
