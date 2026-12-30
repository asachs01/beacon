import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nContext, createI18n } from '../i18n';
import { DirectPhotoSettings } from '../components/DirectPhotoSettings';
import { DEFAULT_ON_DEVICE_PHOTO_SETTINGS } from './settings';

vi.mock('../calendar-sources/direct/config', () => ({
  isGoogleSignInConfigured: vi.fn(() => false),
  isMicrosoftSignInConfigured: vi.fn(() => false),
}));

vi.mock('./settings', async () => {
  const actual = await vi.importActual<typeof import('./settings')>('./settings');
  return {
    ...actual,
    loadOnDevicePhotoSettings: vi.fn(async () => DEFAULT_ON_DEVICE_PHOTO_SETTINGS),
    saveOnDevicePhotoSettings: vi.fn(async () => undefined),
  };
});

vi.mock('../calendar-sources/direct/vault', () => ({
  vaultGet: vi.fn(async () => null),
}));

vi.mock('../calendar-sources/direct/oauth', () => ({
  disconnectPhotoSlot: vi.fn(),
  resumePendingOAuth: vi.fn(async () => undefined),
  signInGooglePhotos: vi.fn(),
  signInMicrosoftPhotos: vi.fn(),
}));

vi.mock('../on-device/blobs', () => ({
  listScreensaverPhotoIds: vi.fn(async () => []),
}));

describe('DirectPhotoSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hides the cloud photo panel when no provider is configured', async () => {
    const { isGoogleSignInConfigured, isMicrosoftSignInConfigured } = await import('../calendar-sources/direct/config');
    vi.mocked(isGoogleSignInConfigured).mockReturnValue(false);
    vi.mocked(isMicrosoftSignInConfigured).mockReturnValue(false);

    const { container } = render(
      <I18nContext.Provider value={createI18n('en')}>
        <DirectPhotoSettings onPhotosChanged={() => undefined} />
      </I18nContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText(/Google Photos/i)).toBeNull();
    expect(screen.queryByText(/OneDrive/i)).toBeNull();
  });

  it('mentions only Google Photos when Microsoft is not configured', async () => {
    const { isGoogleSignInConfigured, isMicrosoftSignInConfigured } = await import('../calendar-sources/direct/config');
    vi.mocked(isGoogleSignInConfigured).mockReturnValue(true);
    vi.mocked(isMicrosoftSignInConfigured).mockReturnValue(false);

    render(
      <I18nContext.Provider value={createI18n('en')}>
        <DirectPhotoSettings onPhotosChanged={() => undefined} />
      </I18nContext.Provider>,
    );

    expect(await screen.findByText(/copy pictures from Google Photos onto this device/i)).toBeInTheDocument();
    expect(screen.queryByText(/OneDrive/i)).toBeNull();
    expect(screen.getByText('Google Photos')).toBeInTheDocument();
  });

  it('mentions only OneDrive when Google is not configured', async () => {
    const { isGoogleSignInConfigured, isMicrosoftSignInConfigured } = await import('../calendar-sources/direct/config');
    vi.mocked(isGoogleSignInConfigured).mockReturnValue(false);
    vi.mocked(isMicrosoftSignInConfigured).mockReturnValue(true);

    render(
      <I18nContext.Provider value={createI18n('en')}>
        <DirectPhotoSettings onPhotosChanged={() => undefined} />
      </I18nContext.Provider>,
    );

    expect(await screen.findByText(/copy pictures from OneDrive onto this device/i)).toBeInTheDocument();
    expect(screen.queryByText(/Google Photos/i)).toBeNull();
    expect(screen.getByText('OneDrive')).toBeInTheDocument();
  });
});
