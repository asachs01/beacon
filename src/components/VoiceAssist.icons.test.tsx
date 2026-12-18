import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyStoredTheme } from '../hooks/useTheme';
import { getTheme } from '../styles/themes';
import { VoiceAssist } from './VoiceAssist';

class FakeRecognition {
  lang = '';
  interimResults = false;
  continuous = false;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();
  onresult = null;
  onerror = null;
  onend = null;
}

describe('voice assist button icons', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'SpeechRecognition');
    Reflect.deleteProperty(window, 'webkitSpeechRecognition');
    const root = document.documentElement;
    for (const prop of ['--bg-primary', '--bg-surface', '--bg-secondary', '--text-primary', '--bg-header', '--bg-sidebar', '--bg-today', '--border', '--border-subtle', '--text-secondary', '--grid-lines', '--accent', '--shadow', '--font-mono', '--color-on-accent', '--color-brand-text']) {
      root.style.removeProperty(prop);
    }
    for (let i = 1; i <= 6; i += 1) root.style.removeProperty(`--event-${i}`);
    root.removeAttribute('data-theme');
  });

  it('gives the mic and the keyboard an accessible name and a title', () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(window, 'SpeechRecognition', {
      value: FakeRecognition,
      configurable: true,
      writable: true,
    });
    render(
      <VoiceAssist
        placement="kiosk"
        getClient={() => null}
        onNavigate={() => {}}
        onRefreshChores={() => {}}
      />,
    );

    for (const name of ['Hold to talk', 'Type a command']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveAttribute('title', name);
      expect(button.querySelector('svg')).not.toBeNull();
      const icon = button.querySelector('.voice-assist-icon');
      expect(icon).not.toBeNull();
    }
  });

  it('sizes the icon in CSS and clears the native button face', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/voice-assist.css'), 'utf8');
    expect(css).toMatch(/-webkit-appearance:\s*none/);
    expect(css).toMatch(/\.voice-assist-icon svg\s*\{[^}]*width:\s*22px/s);
    expect(css).toMatch(/\.voice-assist-icon svg\s*\{[^}]*height:\s*22px/s);
    expect(css).toMatch(/\.voice-assist-icon svg\s*\{[^}]*stroke:\s*currentColor/s);
    expect(css).toMatch(/background-color:\s*#fff/);
    expect(css).toMatch(/background-color:\s*var\(--bg-surface,\s*var\(--bg-secondary,\s*#fff\)\)/);
    expect(css).toMatch(/color:\s*#1a1a1a/);
    expect(css).toMatch(/color:\s*var\(--text-primary,\s*#1a1a1a\)/);
  });

  it('uses themed surfaces for the bubbles and card so dark mode is not white-on-white', () => {
    localStorage.setItem('beacon-theme', 'midnight');
    applyStoredTheme();
    const root = document.documentElement;
    const midnight = getTheme('midnight');
    const surface = root.style.getPropertyValue('--bg-surface').trim();
    const secondary = root.style.getPropertyValue('--bg-secondary').trim();
    const text = root.style.getPropertyValue('--text-primary').trim();
    expect(surface).toBe(midnight.colors.surface);
    expect(secondary).toBe(midnight.colors.surface);
    expect(secondary.toLowerCase()).not.toBe('#fff');
    expect(secondary.toLowerCase()).not.toBe('#ffffff');
    expect(secondary).not.toBe('');
    expect(text).toBe(midnight.colors.text);
    expect(text.toLowerCase()).not.toBe('#fff');
    expect(root.getAttribute('data-theme')).toBe('dark');
    // Tokens are on :root, which Kid Display (outside .beacon) inherits.
    expect(root.tagName).toBe('HTML');

    const css = readFileSync(join(process.cwd(), 'src/styles/voice-assist.css'), 'utf8');
    const block = (selector: string) => css.match(new RegExp(`${selector}\\s*\\{([^}]+)\\}`, 's'))?.[1] ?? '';
    for (const body of [
      block('\\.voice-assist-mic,\\s*\\.voice-assist-type'),
      block('\\.voice-assist-card'),
    ]) {
      expect(body).toMatch(/var\(--bg-surface,\s*var\(--bg-secondary,\s*#fff\)\)/);
      expect(body).toMatch(/var\(--text-primary,\s*#1a1a1a\)/);
      expect(body).not.toMatch(/background(?:-color)?:\s*var\(--bg-secondary,\s*#fff\)\s*;/);
    }
    const dark = css.match(/html\[data-theme="dark"\][\s\S]*?\{[^}]+\}/)?.[0] ?? '';
    expect(dark).toContain('.voice-assist-mic');
    expect(dark).toContain('.voice-assist-type');
    expect(dark).toContain('.voice-assist-card');
    expect(dark).toMatch(/var\(--text-primary/);
  });
});
