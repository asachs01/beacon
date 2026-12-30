import { useCallback, useEffect, useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  isGoogleSignInConfigured,
  isMicrosoftSignInConfigured,
} from '../calendar-sources/direct/config';
import {
  disconnectPhotoSlot,
  resumePendingOAuth,
  signInGooglePhotos,
  signInMicrosoftPhotos,
} from '../calendar-sources/direct/oauth';
import { vaultGet } from '../calendar-sources/direct/vault';
import { listScreensaverPhotoIds } from '../on-device/blobs';
import { pickGooglePhotos, clearGooglePhotoBlobs } from '../photo-sources/google-picker';
import {
  clearOneDrivePhotoBlobs,
  listOneDriveChildren,
  refreshOneDriveFolder,
  type OneDriveEntry,
} from '../photo-sources/onedrive';
import {
  loadOnDevicePhotoSettings,
  saveOnDevicePhotoSettings,
  type OnDevicePhotoSettings,
} from '../photo-sources/settings';
import { useTranslation } from '../i18n';

export function DirectPhotoSettings({ onPhotosChanged }: { onPhotosChanged: () => void }) {
  const { t } = useTranslation();
  const googleReady = isGoogleSignInConfigured();
  const microsoftReady = isMicrosoftSignInConfigured();
  const [settings, setSettings] = useState<OnDevicePhotoSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [folderId, setFolderId] = useState<string | undefined>(undefined);
  const [trail, setTrail] = useState<Array<{ id?: string; name: string }>>([{ name: 'OneDrive' }]);
  const [entries, setEntries] = useState<OneDriveEntry[]>([]);

  const reload = useCallback(async () => {
    const next = await loadOnDevicePhotoSettings();
    const googleToken = await vaultGet('google.photos.access');
    const microsoftToken = await vaultGet('microsoft.photos.access');
    const merged = {
      ...next,
      google: { ...next.google, connected: next.google.connected || !!googleToken },
      onedrive: { ...next.onedrive, connected: next.onedrive.connected || !!microsoftToken },
    };
    if (merged.google.connected !== next.google.connected || merged.onedrive.connected !== next.onedrive.connected) {
      await saveOnDevicePhotoSettings(merged);
    }
    setSettings(merged);
  }, []);

  useEffect(() => {
    void reload();
    const finish = (url?: string) => {
      void (async () => {
        try {
          await resumePendingOAuth(url);
          await reload();
        } catch {
          setError(t('settings.onDevice.photoConnectFailed'));
        }
      })();
    };
    finish();
    let handle: { remove: () => Promise<void> } | undefined;
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appUrlOpen', (event) => finish(event.url)).then((h) => {
        handle = h;
      });
    }
    return () => {
      void handle?.remove();
    };
  }, [reload, t]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await reload();
      onPhotosChanged();
      await listScreensaverPhotoIds();
    } catch {
      setError(t('settings.onDevice.photoConnectFailed'));
    } finally {
      setBusy(false);
    }
  };

  const browse = async (id?: string) => {
    const rows = await listOneDriveChildren(id);
    setFolderId(id);
    setEntries(rows);
  };

  // Hide the cloud photo panel entirely when this build has no photo providers.
  if (!googleReady && !microsoftReady) return null;
  if (!settings) return null;

  const sourcesDescKey = googleReady && microsoftReady
    ? 'settings.onDevice.photosSourcesDescBoth'
    : googleReady
      ? 'settings.onDevice.photosSourcesDescGoogle'
      : 'settings.onDevice.photosSourcesDescOneDrive';

  const icloudNoteKey = googleReady && microsoftReady
    ? 'settings.onDevice.icloudPhotosNoteBoth'
    : googleReady
      ? 'settings.onDevice.icloudPhotosNoteGoogle'
      : 'settings.onDevice.icloudPhotosNoteOneDrive';

  return (
    <>
      <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
        {t(sourcesDescKey)}
      </p>
      <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
        {t(icloudNoteKey)}
      </p>

      {googleReady && (
        <div style={{ padding: '0 20px 16px' }}>
          <div className="settings-group-title">{t('settings.onDevice.googlePhotosTitle')}</div>
          <p className="settings-row-sublabel">{t('settings.onDevice.googlePhotosDesc')}</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!settings.google.connected ? (
              <button type="button" className="settings-btn" disabled={busy} onClick={() => { void run(() => signInGooglePhotos()); }}>
                {t('settings.onDevice.googlePhotosConnect')}
              </button>
            ) : (
              <>
                <button type="button" className="settings-btn" disabled={busy} onClick={() => { void run(async () => { await pickGooglePhotos(); }); }}>
                  {busy ? t('settings.onDevice.photoPickWaiting') : t('settings.onDevice.googlePhotosPick')}
                </button>
                <button
                  type="button"
                  className="settings-btn"
                  disabled={busy}
                  onClick={() => {
                    void run(async () => {
                      await clearGooglePhotoBlobs();
                      await disconnectPhotoSlot('google-photos');
                    });
                  }}
                >
                  {t('settings.onDevice.googlePhotosDisconnect')}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {microsoftReady && (
        <div style={{ padding: '0 20px 16px' }}>
          <div className="settings-group-title">{t('settings.onDevice.onedriveTitle')}</div>
          <p className="settings-row-sublabel">{t('settings.onDevice.onedriveDesc')}</p>
          {!settings.onedrive.connected ? (
            <button type="button" className="settings-btn" disabled={busy} onClick={() => { void run(() => signInMicrosoftPhotos()); }}>
              {t('settings.onDevice.onedriveConnect')}
            </button>
          ) : (
            <>
              {settings.onedrive.folderName && (
                <p className="settings-row-sublabel">
                  {t('settings.onDevice.onedriveFolder', { name: settings.onedrive.folderName })}
                </p>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <button type="button" className="settings-btn" disabled={busy} onClick={() => { void run(() => browse(folderId)); }}>
                  {t('settings.onDevice.onedriveBrowse')}
                </button>
                {folderId && (
                  <button
                    type="button"
                    className="settings-btn settings-btn--primary"
                    disabled={busy}
                    onClick={() => {
                      const name = trail[trail.length - 1]?.name || 'OneDrive';
                      void run(async () => { await refreshOneDriveFolder(folderId, name); });
                    }}
                  >
                    {t('settings.onDevice.onedriveUseFolder')}
                  </button>
                )}
                {settings.onedrive.folderId && (
                  <button
                    type="button"
                    className="settings-btn"
                    disabled={busy}
                    onClick={() => {
                      void run(async () => {
                        await refreshOneDriveFolder(settings.onedrive.folderId, settings.onedrive.folderName || 'OneDrive');
                      });
                    }}
                  >
                    {t('settings.onDevice.onedriveRefresh')}
                  </button>
                )}
                <button
                  type="button"
                  className="settings-btn"
                  disabled={busy}
                  onClick={() => {
                    void run(async () => {
                      await clearOneDrivePhotoBlobs();
                      await disconnectPhotoSlot('microsoft-photos');
                    });
                  }}
                >
                  {t('settings.onDevice.onedriveDisconnect')}
                </button>
              </div>
              {trail.length > 1 && (
                <button
                  type="button"
                  className="settings-btn"
                  disabled={busy}
                  onClick={() => {
                    const next = trail.slice(0, -1);
                    setTrail(next);
                    void run(() => browse(next[next.length - 1]?.id));
                  }}
                >
                  {t('settings.onDevice.onedriveUp')}
                </button>
              )}
              {entries.filter((row) => row.folder).map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="settings-btn"
                  style={{ display: 'block', marginTop: 6 }}
                  disabled={busy}
                  onClick={() => {
                    setTrail((prev) => [...prev, { id: row.id, name: row.name }]);
                    void run(() => browse(row.id));
                  }}
                >
                  {row.name}
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {error && <p style={{ color: 'var(--color-danger, #ef4444)', margin: '0 20px 12px' }}>{error}</p>}
    </>
  );
}
