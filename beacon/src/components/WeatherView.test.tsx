import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigCache } from '../config';
import { WeatherView } from './WeatherView';

const CONNECT = 'Connect Home Assistant to see the weather.';

function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, statusText: status === 503 ? 'Service Unavailable' : '' });
}

function stubFetch(routes: Record<string, () => Response>) {
  const fetchMock = vi.fn(async (url: string) => {
    const route = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    return route ? routes[route]() : respond(404, {});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  resetRuntimeConfigCache();
});

afterEach(() => {
  delete window.__BEACON_CONFIG__;
  resetRuntimeConfigCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('WeatherView without weather data', () => {
  it('asks to connect Home Assistant and makes no Home Assistant calls when the server has none', async () => {
    window.__BEACON_CONFIG__ = { ha_configured: false };
    const fetchMock = stubFetch({
      '/beacon-api/runtime-config': () => respond(200, { ha_configured: false }),
    });
    render(<WeatherView />);

    expect(await screen.findByText(CONNECT)).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/beacon-api/runtime-config']);
  });

  it('loads on Retry once Home Assistant has been set up', async () => {
    window.__BEACON_CONFIG__ = { ha_configured: false };
    let configured = false;
    stubFetch({
      '/beacon-api/runtime-config': () => respond(200, configured ? {} : { ha_configured: false }),
      '/api/states/': () => respond(200, {
        entity_id: 'weather.home', state: 'sunny', attributes: { temperature: 71, temperature_unit: '°F' },
      }),
      '/beacon-action/service': () => respond(200, { service_response: {} }),
    });
    render(<WeatherView />);
    await screen.findByText(CONNECT);

    configured = true;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('71°F')).toBeInTheDocument();
  });

  it.each([
    ['the server says Home Assistant is missing', { error: 'x', code: 'ha_not_configured' }, CONNECT],
    ['Home Assistant is down', { error: 'x' }, 'Failed to fetch weather'],
  ])('hides the 503 when %s', async (_name, body, expected) => {
    window.__BEACON_CONFIG__ = {};
    stubFetch({ '/api/states': () => respond(503, body) });
    const { container } = render(<WeatherView />);

    expect(await screen.findByText(expected)).toBeInTheDocument();
    expect(container).not.toHaveTextContent('503');
  });
});
