import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScreenSaver } from './ScreenSaver';

vi.mock('../hooks/useHaEntities', () => ({
  useHaEntities: (ids: string[]) => Object.fromEntries(ids.map((id) => [id, {
    entity_id: id,
    state: '21.5',
    attributes: { friendly_name: id, unit_of_measurement: '°C' },
  }])),
}));

const JPEG = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });

async function idleFor(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function imageResponse() {
  return {
    ok: true,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null) },
    blob: async () => JPEG,
  };
}

describe('screen saver camera and tiles (#430)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 14, 45, 0));
    window.__BEACON_CONFIG__ = { family_name: 'Test' };
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(imageResponse());
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:camera');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    delete window.__BEACON_CONFIG__;
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows a camera snapshot and applies photo fit', async () => {
    render(
      <ScreenSaver
        mode="camera"
        cameraEntity="camera.front_door"
        photoFit="contain"
        screenSaverTimeoutMin={1}
      />,
    );
    await idleFor(60_000);

    expect(screen.getByTestId('screensaver-overlay')).toHaveAttribute('data-screensaver-mode', 'camera');
    expect(screen.getByTestId('screensaver-camera')).toHaveAttribute('data-photo-fit', 'contain');
    expect(screen.getByRole('img', { name: 'Camera' })).toHaveAttribute('src', 'blob:camera');
    expect(screen.queryByTestId('screensaver-clock')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalled();
    const firstUrl = String(fetchMock.mock.calls[0][0]);
    expect(firstUrl).toContain('/beacon-api/ha-camera/camera.front_door');
    expect(firstUrl).not.toContain('session=');
    expect(fetchMock.mock.calls[0][1]).toEqual(
      expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }),
    );
  });

  it('revokes the previous blob URL on refresh and on unmount', async () => {
    let blobCount = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:camera-${++blobCount}`);
    const { unmount } = render(
      <ScreenSaver
        mode="camera"
        cameraEntity="camera.front_door"
        screenSaverTimeoutMin={1}
      />,
    );
    await idleFor(60_000);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    await idleFor(8_000);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:camera-1');

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:camera-2');
  });

  it('loads a direct-HA camera still with Bearer auth as a blob URL', async () => {
    delete window.__BEACON_CONFIG__;
    const { patchConfig, resetRuntimeConfigCache } = await import('../config');
    resetRuntimeConfigCache();
    patchConfig({ ha_url: 'http://ha.local:8123', ha_token: 'direct-token' });

    render(
      <ScreenSaver
        mode="camera"
        cameraEntity="camera.front_door"
        screenSaverTimeoutMin={1}
      />,
    );
    await idleFor(60_000);

    expect(screen.getByTestId('screensaver-camera')).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0][0])).toContain('http://ha.local:8123/api/camera_proxy/camera.front_door');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      headers: { Authorization: 'Bearer direct-token' },
    });
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('direct-token');
  });

  it('shows the clock overlay in camera_clock mode', async () => {
    render(
      <ScreenSaver
        mode="camera_clock"
        cameraEntity="camera.front_door"
        screenSaverTimeoutMin={1}
      />,
    );
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-camera')).toBeInTheDocument();
    expect(screen.getByTestId('screensaver-clock')).toHaveTextContent('2:45');
  });

  it('stops camera polling after wake', async () => {
    render(
      <ScreenSaver
        mode="camera"
        cameraEntity="camera.front_door"
        screenSaverTimeoutMin={1}
      />,
    );
    await idleFor(60_000);
    const fetchesWhileActive = fetchMock.mock.calls.length;
    expect(fetchesWhileActive).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId('screensaver-overlay'));
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();

    await idleFor(16_000);
    expect(fetchMock.mock.calls.length).toBe(fetchesWhileActive);
  });

  it('falls back to the clock when the camera entity is missing', async () => {
    render(<ScreenSaver mode="camera" cameraEntity="" screenSaverTimeoutMin={1} />);
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-overlay')).toHaveAttribute('data-screensaver-mode', 'clock');
    expect(screen.getByTestId('screensaver-clock')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the clock when the camera snapshot fails', async () => {
    fetchMock.mockRejectedValue(new Error('camera down'));
    render(
      <ScreenSaver
        mode="camera_clock"
        cameraEntity="camera.front_door"
        screenSaverTimeoutMin={1}
      />,
    );
    await idleFor(60_000);
    expect(screen.getByTestId('screensaver-overlay')).toHaveAttribute('data-screensaver-mode', 'clock');
    expect(screen.getByTestId('screensaver-clock')).toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-camera')).not.toBeInTheDocument();
  });

  it('moves tiles with the clock every 30 seconds and never shows more than three', async () => {
    const values = [0.1, 0.2, 0.9, 0.8];
    let call = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => values[call++ % values.length]);
    render(
      <ScreenSaver
        mode="clock"
        tiles={['sensor.one', 'sensor.two', 'sensor.three', 'sensor.four']}
        screenSaverTimeoutMin={1}
      />,
    );
    await idleFor(60_000);

    const tiles = screen.getByTestId('screensaver-tiles');
    expect(screen.getAllByTestId('screensaver-tile')).toHaveLength(3);
    expect(tiles).toHaveTextContent('sensor.one');
    expect(tiles).not.toHaveTextContent('sensor.four');
    const anchor = screen.getByTestId('screensaver-clock');
    expect(anchor).toHaveStyle({ left: '22%', top: '29%' });

    await idleFor(30_000);
    expect(anchor).toHaveStyle({ left: '78%', top: '71%' });
    expect(screen.getByTestId('screensaver-tiles')).toBeInTheDocument();
  });
});
