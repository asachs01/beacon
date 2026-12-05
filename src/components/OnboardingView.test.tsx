import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import OnboardingView from './OnboardingView';

function goToUrlStep(url: string) {
  render(<OnboardingView onComplete={vi.fn()} />);
  fireEvent.click(screen.getByText('Get Started'));
  fireEvent.change(screen.getByPlaceholderText('https://homeassistant.local:8123'), {
    target: { value: url },
  });
  fireEvent.click(screen.getByText('Connect'));
}

describe('OnboardingView connection test', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('names cors_allowed_origins when Home Assistant answers but blocks the app', async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
      init?.mode === 'no-cors'
        ? Promise.resolve(new Response(null, { status: 200 }))
        : Promise.reject(new TypeError('Failed to fetch')),
    );
    vi.stubGlobal('fetch', fetchMock);
    goToUrlStep('http://homeassistant.local:8123');
    await waitFor(() => expect(screen.getByText(/cors_allowed_origins/)).toBeTruthy());
    expect(screen.getByText(new RegExp(window.location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('http://homeassistant.local:8123/api/', expect.objectContaining({ mode: 'no-cors' }));
  });

  it('keeps the not-reachable message when nothing answers', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    goToUrlStep('http://192.168.1.20:8123');
    await waitFor(() => expect(screen.getByText(/Could not reach Home Assistant/)).toBeTruthy());
  });
});
