import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import OnboardingView from './OnboardingView';

const { isNativePlatform, nativeGet, mixedContent } = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  nativeGet: vi.fn(),
  mixedContent: vi.fn(() => false),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform },
  CapacitorHttp: { get: nativeGet },
}));

vi.mock('../api/addon-connection', async () => {
  const actual = await vi.importActual<typeof import('../api/addon-connection')>('../api/addon-connection');
  return {
    ...actual,
    isMixedContentUrl: (url: string, protocol?: string) => mixedContent(url, protocol),
  };
});

const HA_URL = 'http://homeassistant.local:8123';
const API_URL = `${HA_URL}/api/`;

function goToUrlStep(url: string) {
  render(<OnboardingView onComplete={vi.fn()} />);
  const direct = screen.queryByRole('button', { name: /Connect directly to Home Assistant/ });
  if (direct) fireEvent.click(direct);
  else fireEvent.click(screen.getByText('Get Started'));
  fireEvent.change(screen.getByPlaceholderText('http://homeassistant.local:8123'), {
    target: { value: url },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
}

function stubFetch(impl: (...args: [string, RequestInit?]) => Promise<Response>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function browserFetchThrows() {
  return stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
}

function opaqueWhenNoCors() {
  return stubFetch((_url, init) =>
    init?.mode === 'no-cors'
      ? Promise.resolve(new Response(null, { status: 200 }))
      : Promise.reject(new TypeError('Failed to fetch')),
  );
}

function probeReturns(status: number) {
  isNativePlatform.mockReturnValue(true);
  nativeGet.mockResolvedValue({ status, data: '', headers: {}, url: API_URL });
  return browserFetchThrows();
}

describe('OnboardingView connection test', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    isNativePlatform.mockReset();
    isNativePlatform.mockReturnValue(false);
    nativeGet.mockReset();
    mixedContent.mockReset();
    mixedContent.mockReturnValue(false);
  });

  it.each([401, 200])('reaches authentication when a CORS-enabled GET answers %s', async (status) => {
    const fetchMock = stubFetch(async () => new Response(null, { status }));
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText('Authentication')).toBeTruthy());
    expect(nativeGet).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(API_URL, { method: 'GET' });
    expect(fetchMock.mock.calls[0]?.[1]).not.toHaveProperty('headers');
    expect(screen.queryByText(/blocked this app/)).toBeNull();
  });

  it('shows the status when the browser can read another error', async () => {
    stubFetch(async () => new Response(null, { status: 500 }));
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText(/Connection failed \(HTTP 500\)/)).toBeTruthy());
    expect(nativeGet).not.toHaveBeenCalled();
    expect(screen.queryByText('Authentication')).toBeNull();
  });

  it('names a proxy when the browser can read HTTP 400', async () => {
    stubFetch(async () => new Response(null, { status: 400 }));
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText(/rejected the request \(HTTP 400\)/)).toBeTruthy());
    expect(screen.getByText(/Tailscale Serve/)).toBeTruthy();
    expect(screen.getByText(/Trust X-Forwarded-For/)).toBeTruthy();
    expect(screen.getByText(/use_x_forwarded_for/)).toBeTruthy();
    expect(screen.getByText(/trusted proxies/)).toBeTruthy();
    expect(screen.getByText(/100\.64\.0\.0\/10/)).toBeTruthy();
    expect(screen.getByText(/127\.0\.0\.1/)).toBeTruthy();
    expect(screen.getByText(/Settings > System > Network > HTTP server/)).toBeTruthy();
    expect(nativeGet).not.toHaveBeenCalled();
    expect(screen.queryByText(/CORS allowed origins/)).toBeNull();
    expect(screen.queryByText(/cors_allowed_origins/)).toBeNull();
    expect(screen.queryByText(/blocked this app/)).toBeNull();
  });

  it('names an IP ban when the browser can read HTTP 403', async () => {
    stubFetch(async () => new Response(null, { status: 403 }));
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText(/ip_bans\.yaml/)).toBeTruthy());
    expect(nativeGet).not.toHaveBeenCalled();
  });

  it('names both CORS and a proxy when the browser cannot read the reply', async () => {
    const fetchMock = opaqueWhenNoCors();
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText(/could not read the reply/)).toBeTruthy());
    expect(screen.getByText(/CORS allowed origins/)).toBeTruthy();
    expect(screen.getByText(/trusted proxies/)).toBeTruthy();
    expect(screen.getByText(/100\.64\.0\.0\/10/)).toBeTruthy();
    expect(screen.getByText(/127\.0\.0\.1/)).toBeTruthy();
    expect(screen.getByText(/Trust X-Forwarded-For/)).toBeTruthy();
    expect(screen.getByText(/cors_allowed_origins/)).toBeTruthy();
    expect(screen.getByText(/use_x_forwarded_for/)).toBeTruthy();
    expect(screen.getByText(new RegExp(window.location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy();
    expect(screen.queryByText(/blocked this app/)).toBeNull();
    expect(fetchMock).toHaveBeenNthCalledWith(1, API_URL, { method: 'GET' });
    expect(fetchMock).toHaveBeenNthCalledWith(2, API_URL, { method: 'GET', mode: 'no-cors' });
    expect(nativeGet).not.toHaveBeenCalled();
  });

  it('keeps the not-reachable message when nothing answers in the browser', async () => {
    const fetchMock = browserFetchThrows();
    const url = 'http://192.168.1.20:8123';
    goToUrlStep(url);
    await waitFor(() => expect(screen.getByText(/Could not reach Home Assistant/)).toBeTruthy());
    expect(screen.getByText(/port 80/)).toBeTruthy();
    expect(screen.getByText(/without :8123/)).toBeTruthy();
    expect(fetchMock).toHaveBeenNthCalledWith(1, `${url}/api/`, { method: 'GET' });
    expect(fetchMock).toHaveBeenNthCalledWith(2, `${url}/api/`, { method: 'GET', mode: 'no-cors' });
    expect(nativeGet).not.toHaveBeenCalled();
  });

  it.each([200, 401])('treats a native %s as a real CORS block', async (status) => {
    const fetchMock = probeReturns(status);
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText(/blocked this app/)).toBeTruthy());
    expect(screen.getByText(/CORS allowed origins/)).toBeTruthy();
    expect(screen.getByText(new RegExp(window.location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy();
    expect(screen.queryByText(/trusted proxies/)).toBeNull();
    expect(screen.queryByText(/use_x_forwarded_for/)).toBeNull();
    expect(screen.queryByText(/could not read the reply/)).toBeNull();
    expect(nativeGet).toHaveBeenCalledWith({ url: API_URL });
    expect(fetchMock).toHaveBeenCalledWith(API_URL, { method: 'GET' });
    expect(fetchMock).not.toHaveBeenCalledWith(API_URL, expect.objectContaining({ mode: 'no-cors' }));
    expect(screen.queryByText('Authentication')).toBeNull();
  });

  it('names trusted proxies when the native probe gets HTTP 400', async () => {
    probeReturns(400);
    goToUrlStep(`${HA_URL}/`);
    await waitFor(() => expect(screen.getByText(/use_x_forwarded_for/)).toBeTruthy());
    expect(screen.getByText(/Tailscale Serve/)).toBeTruthy();
    expect(screen.getByText(/Trust X-Forwarded-For/)).toBeTruthy();
    expect(screen.getByText(/trusted proxies/)).toBeTruthy();
    expect(screen.getByText(/100\.64\.0\.0\/10/)).toBeTruthy();
    expect(screen.getByText(/127\.0\.0\.1/)).toBeTruthy();
    expect(screen.getByText(/Settings > System > Network > HTTP server/)).toBeTruthy();
    expect(screen.queryByText(/CORS allowed origins/)).toBeNull();
    expect(screen.queryByText(/cors_allowed_origins/)).toBeNull();
    expect(nativeGet).toHaveBeenCalledWith({ url: API_URL });
  });

  it('names an IP ban when the native probe gets HTTP 403', async () => {
    probeReturns(403);
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText(/ip_bans\.yaml/)).toBeTruthy());
    expect(screen.getByText(/HTTP 403/)).toBeTruthy();
    expect(screen.queryByText(/CORS allowed origins/)).toBeNull();
  });

  it('shows the real status when the native probe gets another code', async () => {
    probeReturns(502);
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText(/Connection failed \(HTTP 502\)/)).toBeTruthy());
    expect(screen.queryByText(/CORS allowed origins/)).toBeNull();
    expect(screen.queryByText(/trusted proxies/)).toBeNull();
    expect(screen.queryByText(/use_x_forwarded_for/)).toBeNull();
  });

  it('says not reachable when the native probe cannot connect', async () => {
    isNativePlatform.mockReturnValue(true);
    nativeGet.mockRejectedValue(new TypeError('Network error'));
    const fetchMock = browserFetchThrows();
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText(/Could not reach Home Assistant/)).toBeTruthy());
    expect(screen.getByText(/port 80/)).toBeTruthy();
    expect(screen.getByText(/without :8123/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(API_URL, { method: 'GET' });
    expect(fetchMock).not.toHaveBeenCalledWith(API_URL, expect.objectContaining({ mode: 'no-cors' }));
    expect(screen.queryByText(/CORS allowed origins/)).toBeNull();
  });
});

describe('OnboardingView connection mode', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    isNativePlatform.mockReset();
    isNativePlatform.mockReturnValue(false);
    nativeGet.mockReset();
    mixedContent.mockReset();
    mixedContent.mockReturnValue(false);
  });

  it('asks a native install to choose the add-on or direct Home Assistant', () => {
    isNativePlatform.mockReturnValue(true);
    render(<OnboardingView onComplete={vi.fn()} />);
    expect(screen.getByRole('button', { name: /I run the Beacon add-on/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Connect directly to Home Assistant/ })).toBeTruthy();
    expect(screen.queryByText('Get Started')).toBeNull();
    expect(screen.queryByPlaceholderText('http://homeassistant.local:8123')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try Demo' })).toBeNull();
  });

  it('offers Try Demo on the native landing screen for App Review', () => {
    isNativePlatform.mockReturnValue(true);
    const onTryDemo = vi.fn();
    render(<OnboardingView onComplete={vi.fn()} onTryDemo={onTryDemo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try Demo' }));
    expect(onTryDemo).toHaveBeenCalledOnce();
    expect(screen.getByText(/No Home Assistant server needed/i)).toBeTruthy();
  });

  it('keeps the direct Home Assistant steps after that choice', async () => {
    isNativePlatform.mockReturnValue(true);
    const fetchMock = stubFetch(async () => new Response(null, { status: 200 }));
    goToUrlStep(HA_URL);
    await waitFor(() => expect(screen.getByText('Authentication')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith(API_URL, { method: 'GET' });
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === 'HEAD')).toBe(false);
    expect(screen.queryByPlaceholderText('http://homeassistant.local:3000')).toBeNull();
  });

  it('probes the add-on with GET /health and continues without an HA token', async () => {
    isNativePlatform.mockReturnValue(true);
    const onAddonConnect = vi.fn();
    const fetchMock = stubFetch(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    render(<OnboardingView onComplete={vi.fn()} onAddonConnect={onAddonConnect} />);
    fireEvent.click(screen.getByRole('button', { name: /I run the Beacon add-on/ }));
    const url = 'http://homeassistant.local:3000/';
    fireEvent.change(screen.getByPlaceholderText('http://homeassistant.local:3000'), {
      target: { value: url },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(onAddonConnect).toHaveBeenCalledWith('http://homeassistant.local:3000'));
    expect(fetchMock).toHaveBeenCalledWith('http://homeassistant.local:3000/health', { method: 'GET' });
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === 'HEAD')).toBe(false);
    expect(screen.queryByText('Authentication')).toBeNull();
    expect(screen.queryByText('Long-lived Access Token')).toBeNull();
  });

  it('reuses the unreachable probe wording for a dead add-on port', async () => {
    isNativePlatform.mockReturnValue(true);
    nativeGet.mockRejectedValue(new Error('network'));
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    render(<OnboardingView onComplete={vi.fn()} onAddonConnect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /I run the Beacon add-on/ }));
    fireEvent.change(screen.getByPlaceholderText('http://homeassistant.local:3000'), {
      target: { value: 'http://homeassistant.local:3001' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.getByText(/Could not reach Home Assistant/)).toBeTruthy());
    expect(screen.getByText(/port 80/)).toBeTruthy();
    expect(screen.getByText(/without :8123/)).toBeTruthy();
    expect(screen.getByText(/add-on Network settings/)).toBeTruthy();
    expect(nativeGet).toHaveBeenCalledWith({ url: 'http://homeassistant.local:3001/health' });
  });

  it('reuses the unreachable probe wording when the port answers with 404', async () => {
    isNativePlatform.mockReturnValue(true);
    stubFetch(async () => new Response('missing', { status: 404 }));
    render(<OnboardingView onComplete={vi.fn()} onAddonConnect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /I run the Beacon add-on/ }));
    fireEvent.change(screen.getByPlaceholderText('http://homeassistant.local:3000'), {
      target: { value: 'http://homeassistant.local:8123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.getByText(/without :8123/)).toBeTruthy());
    expect(nativeGet).not.toHaveBeenCalled();
  });

  it('explains mixed content when the web build cannot call an HTTP add-on', async () => {
    isNativePlatform.mockReturnValue(true);
    render(<OnboardingView onComplete={vi.fn()} onAddonConnect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /I run the Beacon add-on/ }));
    isNativePlatform.mockReturnValue(false);
    mixedContent.mockReturnValue(true);
    const fetchMock = stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    fireEvent.change(screen.getByPlaceholderText('http://homeassistant.local:3000'), {
      target: { value: 'http://homeassistant.local:3000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.getByText(/mixed content/)).toBeTruthy());
    expect(nativeGet).not.toHaveBeenCalled();
    expect(screen.queryByText(/Could not reach Home Assistant/)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalledWith(
      'http://homeassistant.local:3000/health',
      expect.objectContaining({ mode: 'no-cors' }),
    );
  });

  it('on native, skips mixed content and reports an unreachable add-on', async () => {
    isNativePlatform.mockReturnValue(true);
    mixedContent.mockReturnValue(true);
    nativeGet.mockRejectedValue(new Error('network'));
    const fetchMock = stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    render(<OnboardingView onComplete={vi.fn()} onAddonConnect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /I run the Beacon add-on/ }));
    fireEvent.change(screen.getByPlaceholderText('http://homeassistant.local:3000'), {
      target: { value: 'http://homeassistant.local:3000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.getByText(/Could not reach Home Assistant/)).toBeTruthy());
    expect(screen.getByText(/add-on Network settings/)).toBeTruthy();
    expect(screen.queryByText(/mixed content/)).toBeNull();
    expect(nativeGet).toHaveBeenCalledWith({ url: 'http://homeassistant.local:3000/health' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalledWith(
      'http://homeassistant.local:3000/health',
      expect.objectContaining({ mode: 'no-cors' }),
    );
  });

  it('on native, skips mixed content and reports the native HTTP status', async () => {
    isNativePlatform.mockReturnValue(true);
    mixedContent.mockReturnValue(true);
    nativeGet.mockResolvedValue({ status: 502, data: '', headers: {}, url: 'http://homeassistant.local:3000/health' });
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    render(<OnboardingView onComplete={vi.fn()} onAddonConnect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /I run the Beacon add-on/ }));
    fireEvent.change(screen.getByPlaceholderText('http://homeassistant.local:3000'), {
      target: { value: 'http://homeassistant.local:3000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.getByText(/Connection failed \(HTTP 502\)/)).toBeTruthy());
    expect(screen.queryByText(/mixed content/)).toBeNull();
    expect(screen.queryByText(/Could not reach Home Assistant/)).toBeNull();
    expect(nativeGet).toHaveBeenCalledWith({ url: 'http://homeassistant.local:3000/health' });
  });
});
