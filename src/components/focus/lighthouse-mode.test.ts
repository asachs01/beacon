import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasWebGL, selectLighthouseMode } from './lighthouse-mode';

describe('selectLighthouseMode', () => {
  it('uses the SVG mark when the device asks for reduced motion', () => {
    expect(selectLighthouseMode({ reducedMotion: true, webgl: true })).toBe('svg');
  });

  it('uses the SVG mark when WebGL is missing', () => {
    expect(selectLighthouseMode({ reducedMotion: false, webgl: false })).toBe('svg');
  });

  it('uses the SVG mark after the context is lost', () => {
    expect(selectLighthouseMode({ reducedMotion: false, webgl: true, contextLost: true })).toBe('svg');
  });

  it('uses WebGL when motion and a context are available', () => {
    expect(selectLighthouseMode({ reducedMotion: false, webgl: true, contextLost: false })).toBe('webgl');
  });
});

describe('hasWebGL', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is false in jsdom, which has no WebGL context', () => {
    expect(hasWebGL()).toBe(false);
  });

  it('is true when a test mocks a WebGL context', () => {
    const real = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = real(tagName);
      if (tagName === 'canvas') {
        element.getContext = (() => ({})) as typeof element.getContext;
      }
      return element;
    });
    expect(hasWebGL()).toBe(true);
  });
});
