import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    expect(css).toMatch(/background-color:\s*var\(--bg-secondary,\s*#fff\)/);
    expect(css).toMatch(/color:\s*#1a1a1a/);
    expect(css).toMatch(/color:\s*var\(--text-primary,\s*#1a1a1a\)/);
  });
});
