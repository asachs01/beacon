import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisplayScreenSaver } from '../components/ScreenSaver';
import { useSettings } from './useSettings';

const getPhotos = vi.hoisted(() => vi.fn());

vi.mock('../api/photos', () => ({
  getPhotos,
}));

describe('screenSaverPhotoFit persistence', () => {
  beforeEach(() => {
    getPhotos.mockReset();
    getPhotos.mockResolvedValue([
      { url: '/photos/one.jpg', caption: 'One', source: 'local' as const },
    ]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('loads cover through useSettings/withNormalizedFonts when the key is absent, and renders the cover class (#430)', async () => {
    // Existing install saved before screenSaverPhotoFit existed.
    localStorage.setItem('beacon-settings', JSON.stringify({
      familyName: 'Existing Family',
      screenSaverEnabled: true,
      screenSaverMode: 'photos',
      dimTimeout: 1,
      screenSaverTimeout: 1,
      photoDirectory: '/media/family',
      photoInterval: 30,
      photoTransition: 'fade',
      showWeatherOnPhotos: false,
    }));
    const raw = JSON.parse(localStorage.getItem('beacon-settings') ?? '{}') as Record<string, unknown>;
    expect(raw).not.toHaveProperty('screenSaverPhotoFit');

    const { result } = renderHook(() => useSettings());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.settings.screenSaverPhotoFit).toBe('cover');
    expect(result.current.settings.familyName).toBe('Existing Family');
    expect(result.current.settings.screenSaverMode).toBe('photos');

    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 14, 45, 0));
    render(<DisplayScreenSaver settings={result.current.settings} />);

    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const photo = screen.getByTestId('screensaver-photo');
    expect(photo).toHaveAttribute('data-photo-fit', 'cover');
    expect(photo).toHaveClass('screensaver-photo--fit-cover');
  });
});
