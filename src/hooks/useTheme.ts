import { useState, useEffect, useCallback, useMemo } from 'react';
import { NIGHT_THEME_ID, isNightModeActive, nightScheduleFromUnknown } from '../display/night-mode';
import { themes, getTheme, type Theme } from '../styles/themes';

export type ThemeMode = 'auto' | string; // 'auto' or a theme id

const THEME_STORAGE_KEY = 'beacon-theme';
const AUTO_DARK_THEME_KEY = 'beacon-auto-dark-theme';
const DARK_START_HOUR = 19; // 7 PM
const LIGHT_START_HOUR = 6; // 6 AM

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isDaytime(): boolean {
  const hour = new Date().getHours();
  return hour >= LIGHT_START_HOUR && hour < DARK_START_HOUR;
}

/** Apply a Theme's tokens as CSS custom properties on :root */
function applyThemeToDOM(theme: Theme): void {
  const root = document.documentElement;
  const { colors, eventColors, fonts } = theme;

  root.style.setProperty('--bg-primary', colors.background);
  root.style.setProperty('--bg-surface', colors.surface);
  // Voice bubbles, weather, and focus cards read --bg-secondary. Themes only
  // have a surface token, so map it here. These properties live on :root, so
  // Kid Display (rendered outside .beacon) resolves them too.
  root.style.setProperty('--bg-secondary', colors.surface);
  root.style.setProperty('--bg-header', colors.headerBg);
  root.style.setProperty('--bg-sidebar', colors.headerBg);
  root.style.setProperty('--bg-today', colors.todayHighlight);
  root.style.setProperty('--border', colors.gridLines);
  root.style.setProperty('--border-subtle', colors.gridLines);
  root.style.setProperty('--text-primary', colors.text);
  root.style.setProperty('--text-secondary', colors.textSecondary);
  root.style.setProperty('--text-muted', colors.textMuted);
  root.style.setProperty('--color-success-text', colors.successText);
  root.style.setProperty('--grid-lines', colors.gridLines);
  root.style.setProperty('--accent', colors.accent);
  // Text/icons on the accent fill. Only themes that cannot use white
  // (Beacon gold) set this; everyone else keeps the stylesheet fallback.
  if (colors.accentForeground) {
    root.style.setProperty('--color-on-accent', colors.accentForeground);
  } else {
    root.style.removeProperty('--color-on-accent');
  }
  // Gold drawn as text or an icon. Beacon Light darkens it; Beacon Dark
  // keeps brand gold. Other themes fall back to --accent in the stylesheet.
  if (colors.brandText) {
    root.style.setProperty('--color-brand-text', colors.brandText);
  } else {
    root.style.removeProperty('--color-brand-text');
  }
  root.style.setProperty('--shadow', colors.shadow);

  eventColors.forEach((color, i) => {
    root.style.setProperty(`--event-${i + 1}`, color);
  });

  // Heading and body faces are user settings (--font-family-heading / --font-family-body),
  // not part of the color theme, so a theme change can't clobber them.
  root.style.setProperty('--font-mono', fonts.mono);

  // Also set data-theme so other CSS can hook into light/dark if needed.
  // Determine light vs dark by checking luminance of background hex.
  const isDark = isColorDark(colors.background);
  root.setAttribute('data-theme', isDark ? 'dark' : 'light');
}

/** Rough luminance check for a hex color */
function isColorDark(hex: string): boolean {
  const cleaned = hex.replace('#', '');
  if (cleaned.length < 6) return false;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  // Perceived brightness formula
  return (r * 299 + g * 587 + b * 114) / 1000 < 128;
}

function loadStored(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Theme from the public runtime script, used before a device has saved one. */
function publicBootTheme(): string {
  const theme = window.__BEACON_CONFIG__?.theme;
  return typeof theme === 'string' && theme.trim() !== '' ? theme : 'skylight';
}

function persist(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // localStorage unavailable
  }
}

// ---------------------------------------------------------------------------
// Eager theme application (called before React renders to prevent flash)
// ---------------------------------------------------------------------------

export function applyStoredTheme(): void {
  try {
    const raw = localStorage.getItem('beacon-settings');
    if (raw) {
      const schedule = nightScheduleFromUnknown(JSON.parse(raw));
      if (schedule && isNightModeActive(schedule, new Date())) {
        applyThemeToDOM(getTheme(NIGHT_THEME_ID));
        return;
      }
    }
  } catch { /* ignore */ }

  const storedId = loadStored(THEME_STORAGE_KEY, publicBootTheme());
  // Also check the settings object for themeId (useSettings stores it there)
  let themeId = storedId;
  try {
    const settingsRaw = localStorage.getItem('beacon-settings');
    if (settingsRaw) {
      const parsed = JSON.parse(settingsRaw);
      if (parsed.themeId) themeId = parsed.themeId;
    }
  } catch { /* ignore */ }

  if (themeId === 'auto') {
    const autoDarkId = loadStored(AUTO_DARK_THEME_KEY, 'midnight');
    applyThemeToDOM(getTheme(isDaytime() ? 'skylight' : autoDarkId));
  } else {
    applyThemeToDOM(getTheme(themeId));
  }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useTheme(options?: { forceId?: string | null }) {
  const forceId = options?.forceId ?? null;
  const [themeId, setThemeIdState] = useState<string>(() =>
    loadStored(THEME_STORAGE_KEY, 'skylight'),
  );

  // The dark theme used by auto mode when it switches to night
  const [autoDarkId] = useState<string>(() =>
    loadStored(AUTO_DARK_THEME_KEY, 'midnight'),
  );

  /** Resolve the active theme object based on current mode and time */
  const resolvedTheme = useMemo<Theme>(() => {
    if (forceId) return getTheme(forceId);
    if (themeId === 'auto') {
      return getTheme(isDaytime() ? 'skylight' : autoDarkId);
    }
    return getTheme(themeId);
  }, [themeId, autoDarkId, forceId]);

  const setTheme = useCallback((id: string) => {
    setThemeIdState(id);
    persist(THEME_STORAGE_KEY, id);
  }, []);

  // Apply CSS custom properties whenever the resolved theme changes
  useEffect(() => {
    applyThemeToDOM(resolvedTheme);
  }, [resolvedTheme]);

  // For auto mode, re-evaluate every 60 seconds so day/night flips on time
  useEffect(() => {
    if (forceId || themeId !== 'auto') return;

    const interval = setInterval(() => {
      const next = getTheme(isDaytime() ? 'skylight' : autoDarkId);
      applyThemeToDOM(next);
    }, 60_000);

    return () => clearInterval(interval);
  }, [themeId, autoDarkId, forceId]);

  const availableThemes = useMemo(
    () => themes.map(({ id, name }) => ({ id, name })),
    [],
  );

  return {
    /** The currently resolved full Theme object */
    theme: resolvedTheme,
    /** The stored theme id (may be 'auto') */
    themeId,
    /** Set the theme by id. Pass 'auto' for time-based switching. */
    setTheme,
    /** List of { id, name } for all registered themes */
    availableThemes,
  };
}
