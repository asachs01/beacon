import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackgroundImage } from './BackgroundImage';
import { BackgroundImageSettings } from './BackgroundImageSettings';

vi.mock('../display/background-image', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../display/background-image')>();
  return {
    ...actual,
    downscaleBackgroundImage: vi.fn(async () => 'data:image/jpeg;base64,/9j/AAAA'),
  };
});

const ID = '0123456789abcdef';
const PORTRAIT_ID = 'fedcba9876543210';

afterEach(() => {
  vi.unstubAllGlobals();
});

function settingsProps(overrides: Partial<Parameters<typeof BackgroundImageSettings>[0]> = {}) {
  return {
    backgroundImage: '',
    backgroundImagePortrait: '',
    backgroundImageStrength: 35,
    backgroundImageBlur: 0,
    onUpdate: vi.fn(),
    ...overrides,
  };
}

describe('BackgroundImage layer', () => {
  it('renders nothing without a stored image', () => {
    const { container } = render(<BackgroundImage imageId="" portraitImageId="" strength={35} blur={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('uses the landscape picture for portrait screens when no portrait picture is set', () => {
    render(<BackgroundImage imageId={ID} portraitImageId="" strength={40} blur={6} />);
    const layer = screen.getByTestId('beacon-background');
    expect(layer).toHaveAttribute('aria-hidden', 'true');
    expect(layer.style.getPropertyValue('--beacon-background-strength')).toBe('0.4');
    expect(layer.style.getPropertyValue('--beacon-background-blur')).toBe('6px');
    expect(layer.style.getPropertyValue('--beacon-background-landscape')).toContain(`/beacon-data/background-image/${ID}`);
    expect(layer.style.getPropertyValue('--beacon-background-portrait')).toContain(`/beacon-data/background-image/${ID}`);
  });

  it('gives portrait screens their own picture', () => {
    render(<BackgroundImage imageId={ID} portraitImageId={PORTRAIT_ID} strength={35} blur={0} />);
    const layer = screen.getByTestId('beacon-background');
    expect(layer.style.getPropertyValue('--beacon-background-landscape')).toContain(ID);
    expect(layer.style.getPropertyValue('--beacon-background-portrait')).toContain(PORTRAIT_ID);
  });

  it('shows only a portrait picture on portrait screens', () => {
    render(<BackgroundImage imageId="" portraitImageId={PORTRAIT_ID} strength={35} blur={0} />);
    const layer = screen.getByTestId('beacon-background');
    expect(layer.style.getPropertyValue('--beacon-background-landscape')).toBe('none');
    expect(layer.style.getPropertyValue('--beacon-background-portrait')).toContain(PORTRAIT_ID);
  });
});

describe('Background image settings', () => {
  it('uploads a landscape picture and saves its id', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: ID }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const props = settingsProps();
    render(<BackgroundImageSettings {...props} />);
    expect(screen.queryByLabelText('Image strength')).toBeNull();
    const file = new File(['x'], 'kitchen.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByTestId('background-image-input-landscape'), { target: { files: [file] } });
    await waitFor(() => expect(props.onUpdate).toHaveBeenCalledWith({ backgroundImage: ID }));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/beacon-data/background-image');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ contentType: 'image/jpeg', data: '/9j/AAAA', slot: 'landscape' });
  });

  it('uploads a portrait picture into the portrait slot', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: PORTRAIT_ID }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const props = settingsProps({ backgroundImage: ID });
    render(<BackgroundImageSettings {...props} />);
    const file = new File(['x'], 'tall.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByTestId('background-image-input-portrait'), { target: { files: [file] } });
    await waitFor(() => expect(props.onUpdate).toHaveBeenCalledWith({ backgroundImagePortrait: PORTRAIT_ID }));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).slot).toBe('portrait');
  });

  it('refuses a file that is not an image', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<BackgroundImageSettings {...settingsProps()} />);
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByTestId('background-image-input-landscape'), { target: { files: [file] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a JPEG, PNG, WebP or GIF image.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the sliders for a stored image and removes one orientation', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const props = settingsProps({ backgroundImage: ID, backgroundImagePortrait: PORTRAIT_ID, backgroundImageBlur: 4 });
    render(<BackgroundImageSettings {...props} />);
    fireEvent.change(screen.getByLabelText('Image strength'), { target: { value: '60' } });
    expect(props.onUpdate).toHaveBeenCalledWith({ backgroundImageStrength: 60 });
    fireEvent.change(screen.getByLabelText('Blur'), { target: { value: '8' } });
    expect(props.onUpdate).toHaveBeenCalledWith({ backgroundImageBlur: 8 });

    fireEvent.click(screen.getByRole('button', { name: 'Portrait: Remove' }));
    expect(props.onUpdate).toHaveBeenCalledWith({ backgroundImagePortrait: '' });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`/beacon-data/background-image/${PORTRAIT_ID}`);
    expect(init.method).toBe('DELETE');
  });
});
