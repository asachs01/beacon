import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { getTheme } from '../styles/themes';
import { applyStoredTheme, useTheme } from './useTheme';

const THEME_PROPS = [
  '--bg-primary',
  '--bg-surface',
  '--bg-secondary',
  '--bg-header',
  '--bg-sidebar',
  '--bg-today',
  '--border',
  '--border-subtle',
  '--text-primary',
  '--text-secondary',
  '--grid-lines',
  '--accent',
  '--shadow',
  '--font-mono',
  '--color-on-accent',
  '--color-brand-text',
];

function clearThemeProps(): void {
  const root = document.documentElement;
  for (const prop of THEME_PROPS) root.style.removeProperty(prop);
  for (let i = 1; i <= 6; i += 1) root.style.removeProperty(`--event-${i}`);
  root.removeAttribute('data-theme');
}

afterEach(clearThemeProps);

describe('applyThemeToDOM dark surfaces', () => {
  it('sets --bg-secondary to the dark surface, not white', () => {
    localStorage.setItem('beacon-theme', 'midnight');
    applyStoredTheme();
    const midnight = getTheme('midnight');
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--bg-surface').trim()).toBe(midnight.colors.surface);
    expect(root.style.getPropertyValue('--bg-secondary').trim()).toBe(midnight.colors.surface);
    expect(midnight.colors.surface.toLowerCase()).not.toBe('#fff');
    expect(midnight.colors.surface.toLowerCase()).not.toBe('#ffffff');
    expect(root.style.getPropertyValue('--text-primary').trim()).toBe(midnight.colors.text);
    expect(root.getAttribute('data-theme')).toBe('dark');
  });

  it('keeps the surface mapping when the hook applies a dark theme', () => {
    renderHook(() => useTheme({ forceId: 'dracula' }));
    const dracula = getTheme('dracula');
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--bg-secondary').trim()).toBe(dracula.colors.surface);
    expect(root.style.getPropertyValue('--bg-surface').trim()).toBe(dracula.colors.surface);
    expect(dracula.colors.surface.toLowerCase()).not.toBe('#fff');
    expect(dracula.colors.surface.toLowerCase()).not.toBe('#ffffff');
    expect(root.getAttribute('data-theme')).toBe('dark');
  });
});
