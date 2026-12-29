import {
  AlertTriangle,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
  Wind,
  type LucideIcon,
} from 'lucide-react';

/** Lucide glyph for a Home Assistant weather condition. */
const WEATHER_GLYPHS: Record<string, LucideIcon> = {
  'clear-night': Moon,
  cloudy: Cloud,
  fog: CloudFog,
  hail: CloudHail,
  lightning: CloudLightning,
  'lightning-rainy': CloudLightning,
  partlycloudy: CloudSun,
  pouring: CloudRain,
  rainy: CloudDrizzle,
  snowy: CloudSnow,
  'snowy-rainy': CloudSnow,
  sunny: Sun,
  windy: Wind,
  'windy-variant': Wind,
  exceptional: AlertTriangle,
};

export function WeatherGlyph({
  condition,
  size = 24,
  className,
}: {
  condition: string;
  size?: number;
  className?: string;
}) {
  const Icon = WEATHER_GLYPHS[condition] ?? CloudSun;
  return <Icon className={className} size={size} strokeWidth={1.5} aria-hidden="true" />;
}
