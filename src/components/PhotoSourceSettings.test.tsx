import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browseMediaFolders } from '../api/photos';
import { isMediaBrowserFolder, PhotoSourceSettings } from './PhotoSourceSettings';

vi.mock('../api/photos', async () => {
  const actual = await vi.importActual<typeof import('../api/photos')>('../api/photos');
  return {
    ...actual,
    browseMediaFolders: vi.fn(),
  };
});

vi.mock('../api/google-photos', () => ({
  isGoogleShareUrl: () => false,
  loadGoogleAlbums: vi.fn(async () => null),
  refreshGoogleAlbums: vi.fn(async () => null),
  saveGoogleAlbums: vi.fn(async () => null),
}));

vi.mock('../i18n', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

const mockBrowse = vi.mocked(browseMediaFolders);

describe('isMediaBrowserFolder (#355)', () => {
  it('keeps Immich expandable image nodes as folders', () => {
    expect(isMediaBrowserFolder({
      media_content_id: 'media-source://immich/user|albums',
      title: 'albums',
      media_content_type: 'image',
      can_expand: true,
    })).toBe(true);
  });

  it('still excludes ordinary image files', () => {
    expect(isMediaBrowserFolder({
      media_content_id: 'media-source://media_source/local/a.jpg',
      media_content_type: 'image/jpeg',
      can_expand: false,
    })).toBe(false);
  });
});

describe('PhotoSourceSettings media browser (#355)', () => {
  beforeEach(() => {
    mockBrowse.mockReset();
  });

  it('shows Immich user and album nodes that use media_content_type image', async () => {
    mockBrowse
      .mockResolvedValueOnce([
        {
          media_content_id: 'media-source://immich',
          title: 'Immich',
          media_content_type: 'app',
          can_expand: true,
        },
        {
          media_content_id: 'media-source://media_source/local',
          title: 'My Media',
          media_content_type: 'directory',
          can_expand: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          media_content_id: 'media-source://immich/cbb4c827-25ab-4d10-9706-9f9580c61545',
          title: 'Family',
          media_content_type: 'image',
          can_expand: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          media_content_id: 'media-source://immich/cbb4c827-25ab-4d10-9706-9f9580c61545|albums',
          title: 'albums',
          media_content_type: 'image',
          can_expand: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          media_content_id: 'media-source://immich/cbb4c827-25ab-4d10-9706-9f9580c61545|albums|918064d2-348e-4818-8c66-cd964ec828d6',
          title: 'Vacation',
          media_content_type: 'image',
          can_expand: true,
        },
      ]);

    const onPhotoDirectory = vi.fn();
    render(<PhotoSourceSettings photoDirectory="" onPhotoDirectory={onPhotoDirectory} />);

    fireEvent.click(screen.getByRole('button', { name: 'settings.integrations.browseMedia' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Immich' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'My Media' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Immich' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Family' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Family' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'albums' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'albums' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Vacation' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Vacation' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'settings.integrations.useThisFolder' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'settings.integrations.useThisFolder' }));

    expect(onPhotoDirectory).toHaveBeenCalledWith(
      'media-source://immich/cbb4c827-25ab-4d10-9706-9f9580c61545|albums|918064d2-348e-4818-8c66-cd964ec828d6',
    );
    // root → Immich → user → albums → album (selected folder also loads)
    expect(mockBrowse).toHaveBeenCalledTimes(5);
    expect(mockBrowse).toHaveBeenLastCalledWith(
      'media-source://immich/cbb4c827-25ab-4d10-9706-9f9580c61545|albums|918064d2-348e-4818-8c66-cd964ec828d6',
    );
  });
});
