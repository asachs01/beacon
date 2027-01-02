import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeScreenSaverMode, type ScreenSaverMode } from '../display/screen-saver-mode';
import type { PhotoTransition } from '../types/photos';
import { ScreenSaver } from './ScreenSaver';

const getPhotos = vi.hoisted(() => vi.fn());

vi.mock('../api/photos', () => ({
  getPhotos,
}));

const PHOTOS = [
  { url: '/photos/one.jpg', caption: 'One', source: 'local' as const },
  { url: '/photos/two.jpg', caption: 'Two', source: 'local' as const },
];

const WEATHER = '34°F Partly cloudy';

function Host({
  mode = 'clock' as ScreenSaverMode,
  dimTimeoutMin = 1,
  screenSaverTimeoutMin = 1,
  photoDirectory = '/media/family',
  photoInterval = 30,
  photoTransition = 'fade' as PhotoTransition,
  photoFit = 'cover' as const,
  suppressed = false,
}: {
  mode?: ScreenSaverMode;
  dimTimeoutMin?: number;
  screenSaverTimeoutMin?: number;
  photoDirectory?: string;
  photoInterval?: number;
  photoTransition?: PhotoTransition;
  photoFit?: 'cover' | 'contain';
  suppressed?: boolean;
}) {
  return (
    <div>
      <main data-testid="prior-view">Calendar</main>
      <ScreenSaver
        enabled
        showWeather
        weatherText={WEATHER}
        dimTimeoutMin={dimTimeoutMin}
        screenSaverTimeoutMin={screenSaverTimeoutMin}
        mode={mode}
        photoDirectory={photoDirectory}
        photoInterval={photoInterval}
        photoTransition={photoTransition}
        photoFit={photoFit}
        suppressed={suppressed}
      />
    </div>
  );
}

async function idleFor(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('screen saver mode', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 14, 45, 0));
    getPhotos.mockReset();
    getPhotos.mockResolvedValue(PHOTOS);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    ['?bombadil=1', true],
    ['?bombadil', true],
    ['?bombadil=0', false],
    ['?bombadil=false', false],
    ['', false],
  ])('polls for idle every second in the demo build only when Bombadil is requested: "%s"', async (search, fastPoll) => {
    vi.stubEnv('VITE_DEMO', 'true');
    window.history.replaceState({}, '', `/${search}`);
    try {
      render(<Host dimTimeoutMin={3 / 60} screenSaverTimeoutMin={3 / 60} />);

      await idleFor(4_000);
      expect(screen.queryByTestId('screensaver-overlay') !== null).toBe(fastPoll);

      await idleFor(6_000);
      expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();
    } finally {
      vi.unstubAllEnvs();
      window.history.replaceState({}, '', '/');
    }
  });

  it('keeps clock as the default for missing and unknown values', () => {
    expect(normalizeScreenSaverMode(undefined)).toBe('clock');
    expect(normalizeScreenSaverMode('')).toBe('clock');
    expect(normalizeScreenSaverMode('slideshow')).toBe('clock');
    expect(normalizeScreenSaverMode('photos')).toBe('photos');
    expect(normalizeScreenSaverMode('photos_clock')).toBe('photos_clock');
    expect(normalizeScreenSaverMode('camera')).toBe('camera');
    expect(normalizeScreenSaverMode('camera_clock')).toBe('camera_clock');
  });

  it('shows the moving clock and does not load photos in clock mode', async () => {
    render(<Host mode="clock" />);
    const view = screen.getByTestId('prior-view');

    await idleFor(60_000);

    expect(screen.getByTestId('screensaver-overlay')).toHaveAttribute('data-screensaver-mode', 'clock');
    expect(screen.getByTestId('screensaver-clock')).toHaveTextContent('2:45');
    expect(screen.getByTestId('screensaver-clock')).toHaveTextContent('Saturday, December 12');
    expect(screen.queryByText(WEATHER)).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(getPhotos).not.toHaveBeenCalled();
    expect(screen.getByTestId('prior-view')).toBe(view);
  });

  it('shows a photo slideshow using the Photos source, interval, and transition', async () => {
    render(<Host mode="photos" photoTransition="slide" photoInterval={15} />);

    await idleFor(60_000);

    expect(screen.getByTestId('screensaver-overlay')).toHaveAttribute('data-screensaver-mode', 'photos');
    expect(screen.getByRole('img', { name: 'One' })).toHaveAttribute('src', '/photos/one.jpg');
    expect(screen.getByTestId('screensaver-photo')).toHaveClass('screensaver-photo--slide');
    expect(screen.getByTestId('screensaver-photo')).toHaveAttribute('data-photo-fit', 'cover');
    expect(screen.getByTestId('screensaver-photo')).toHaveClass('screensaver-photo--fit-cover');
    expect(screen.queryByTestId('screensaver-clock')).not.toBeInTheDocument();
    expect(screen.queryByText(WEATHER)).not.toBeInTheDocument();
    expect(getPhotos).toHaveBeenCalledWith(
      ['ha_media', 'local', 'google_photos'],
      '/media/family',
    );

    await idleFor(15_000);

    expect(screen.getByRole('img', { name: 'Two' })).toBeInTheDocument();
    expect(screen.getByTestId('prior-view')).toHaveTextContent('Calendar');
  });

  it('applies contain photo fit so the whole image can letterbox (#430)', async () => {
    render(<Host mode="photos" photoFit="contain" />);
    await idleFor(60_000);
    const photo = screen.getByTestId('screensaver-photo');
    expect(photo).toHaveAttribute('data-photo-fit', 'contain');
    expect(photo).toHaveClass('screensaver-photo--fit-contain');
  });

  it('shows the photo slideshow with a clock overlay that moves every 30 seconds', async () => {
    const values = [0.1, 0.2, 0.9, 0.8];
    let call = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => values[call++ % values.length]);
    render(<Host mode="photos_clock" photoInterval={120} photoTransition="fade" />);

    await idleFor(60_000);

    expect(screen.getByRole('img', { name: 'One' })).toBeInTheDocument();
    expect(screen.getByTestId('screensaver-photo')).toHaveClass('screensaver-photo--fade');
    const clock = screen.getByTestId('screensaver-clock');
    expect(clock).toHaveTextContent('2:45');
    expect(clock).toHaveTextContent(WEATHER);
    expect(clock).toHaveStyle({ left: '22%', top: '29%' });

    await idleFor(30_000);

    expect(clock).toHaveStyle({ left: '78%', top: '71%' });
    expect(clock).toHaveTextContent(WEATHER);
    expect(screen.getByRole('img', { name: 'One' })).toBeInTheDocument();
  });

  it('keeps the photo clock without weather when disabled or missing', async () => {
    const { rerender } = render(<ScreenSaver mode="photos_clock" screenSaverTimeoutMin={1} weatherText={WEATHER} />);
    await idleFor(60_000);
    expect(screen.queryByText(WEATHER)).not.toBeInTheDocument();
    rerender(<ScreenSaver mode="photos_clock" screenSaverTimeoutMin={1} showWeather />);
    expect(screen.getByTestId('screensaver-clock')).toBeInTheDocument();
    expect(screen.getByTestId('screensaver-photo')).toBeInTheDocument();
    expect(screen.queryByText(WEATHER)).not.toBeInTheDocument();
  });

  it('falls back to the clock when no photos load', async () => {
    getPhotos.mockResolvedValue([]);
    render(<Host mode="photos" />);

    await idleFor(60_000);

    expect(screen.getByTestId('screensaver-overlay')).toHaveAttribute('data-screensaver-mode', 'clock');
    expect(screen.getByTestId('screensaver-clock')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByTestId('prior-view')).toHaveTextContent('Calendar');
  });

  it('falls back to the clock when the photo source errors', async () => {
    getPhotos.mockRejectedValue(new Error('media down'));
    render(<Host mode="photos_clock" />);

    await idleFor(60_000);

    expect(screen.queryByText(WEATHER)).not.toBeInTheDocument();
    expect(screen.getByTestId('screensaver-overlay')).toHaveAttribute('data-screensaver-mode', 'clock');
    expect(screen.getByTestId('screensaver-clock')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('wakes on click and returns to the same view until the idle time passes again', async () => {
    render(<Host />);
    const view = screen.getByTestId('prior-view');
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('screensaver-overlay'));

    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-dim')).not.toBeInTheDocument();
    expect(screen.getByTestId('prior-view')).toBe(view);

    await idleFor(10_000);
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();

    await idleFor(50_000);
    expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();
  });

  it.each([
    ['clock', 'clock', 1, 'screensaver-overlay'],
    ['photos', 'photos', 1, 'screensaver-overlay'],
    ['photos with clock', 'photos_clock', 1, 'screensaver-overlay'],
    ['dim', 'clock', 10, 'screensaver-dim'],
  ] as const)('consumes the mouse click used to wake %s', async (_label, mode, timeout, overlayId) => {
    const onParentClick = vi.fn();
    const onViewClick = vi.fn();
    render(<div onClick={onParentClick}><Host mode={mode} screenSaverTimeoutMin={timeout} /></div>);
    const view = screen.getByTestId('prior-view');
    view.addEventListener('click', onViewClick);
    await idleFor(60_000);

    fireEvent.mouseDown(screen.getByTestId(overlayId));
    const clickTarget = screen.queryByTestId(overlayId) ?? view;
    fireEvent.mouseUp(clickTarget);
    fireEvent.click(clickTarget);

    expect(screen.queryByTestId(overlayId)).not.toBeInTheDocument();
    expect(onViewClick).not.toHaveBeenCalled();
    expect(onParentClick).not.toHaveBeenCalled();

    fireEvent.click(view);
    expect(onViewClick).toHaveBeenCalledTimes(1);
    expect(onParentClick).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['clock', 'clock', 1, 'screensaver-overlay'],
    ['photos', 'photos', 1, 'screensaver-overlay'],
    ['photos with clock', 'photos_clock', 1, 'screensaver-overlay'],
    ['dim', 'clock', 10, 'screensaver-dim'],
  ] as const)('cancels the touch that wakes %s to prevent a synthesized click', async (_label, mode, timeout, overlayId) => {
    render(<Host mode={mode} screenSaverTimeoutMin={timeout} />);
    await idleFor(60_000);

    expect(fireEvent.touchStart(screen.getByTestId(overlayId), { cancelable: true })).toBe(false);
    expect(screen.queryByTestId(overlayId)).not.toBeInTheDocument();
    expect(fireEvent.touchStart(screen.getByTestId('prior-view'), { cancelable: true })).toBe(true);
  });

  it.each([
    ['key press', () => fireEvent.keyDown(window, { key: 'a' })],
    ['touch', () => fireEvent.touchStart(window)],
    ['mouse move', () => fireEvent.mouseMove(window)],
  ])('wakes on %s and leaves the current view in place', async (_label, wake) => {
    render(<Host />);
    const view = screen.getByTestId('prior-view');
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();

    wake();

    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();
    expect(screen.getByTestId('prior-view')).toBe(view);
    expect(view).toHaveTextContent('Calendar');
  });

  it('ignores compatibility mouse moves after a touch so idle timers can resume (#432)', async () => {
    render(<Host dimTimeoutMin={1} screenSaverTimeoutMin={1} />);
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();

    fireEvent.touchStart(window);
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();

    // Chromium compatibility mouse after touch must not keep resetting activity.
    fireEvent.mouseMove(window, {
      sourceCapabilities: { firesTouchEvents: true },
    } as unknown as MouseEvent);
    await idleFor(500);
    fireEvent.mouseMove(window);
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();
  });

  it('wakes immediately when suppressed, stays awake, and resumes the idle timer', async () => {
    const { rerender } = render(<Host dimTimeoutMin={1} screenSaverTimeoutMin={1} />);
    const view = screen.getByTestId('prior-view');
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();

    rerender(<Host dimTimeoutMin={1} screenSaverTimeoutMin={1} suppressed />);

    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-dim')).not.toBeInTheDocument();
    expect(screen.getByTestId('prior-view')).toBe(view);

    await idleFor(120_000);
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-dim')).not.toBeInTheDocument();

    rerender(<Host dimTimeoutMin={1} screenSaverTimeoutMin={1} suppressed={false} />);
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-dim')).not.toBeInTheDocument();

    await idleFor(10_000);
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();

    await idleFor(50_000);
    expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('prior-view')).toBe(view);
  });

  it('wakes from dim while suppressed and dims again after the hold ends', async () => {
    const { rerender } = render(<Host dimTimeoutMin={1} screenSaverTimeoutMin={10} />);
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-dim')).toBeInTheDocument();

    rerender(<Host dimTimeoutMin={1} screenSaverTimeoutMin={10} suppressed />);
    expect(screen.queryByTestId('screensaver-dim')).not.toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();

    await idleFor(120_000);
    expect(screen.queryByTestId('screensaver-dim')).not.toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();

    rerender(<Host dimTimeoutMin={1} screenSaverTimeoutMin={10} suppressed={false} />);
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-dim')).toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();

    await idleFor(9 * 60_000);
    expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();
  });

  it('wakes from the dim overlay without replacing the current view', async () => {
    render(<Host dimTimeoutMin={1} screenSaverTimeoutMin={10} />);
    const view = screen.getByTestId('prior-view');
    await idleFor(60_000);

    expect(screen.getByTestId('screensaver-dim')).toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('screensaver-dim'));

    expect(screen.queryByTestId('screensaver-dim')).not.toBeInTheDocument();
    expect(screen.getByTestId('prior-view')).toBe(view);
  });

  it('falls back to the clock in camera mode when there is no Beacon server', async () => {
    render(<Host mode="camera" />);
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-overlay')).toHaveAttribute('data-screensaver-mode', 'clock');
    expect(screen.getByTestId('screensaver-clock')).toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-camera')).not.toBeInTheDocument();
  });

  it('clears timers on unmount and revokes any object URLs it created', async () => {
    const create = vi.spyOn(URL, 'createObjectURL');
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const { unmount } = render(<Host mode="photos" />);
    await idleFor(60_000);
    expect(screen.getByRole('img', { name: 'One' })).toBeInTheDocument();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
    expect(revoke.mock.calls.length).toBeGreaterThanOrEqual(create.mock.calls.length);
  });
});
