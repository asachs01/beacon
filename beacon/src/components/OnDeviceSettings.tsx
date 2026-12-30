import { useCallback, useEffect, useState } from 'react';
import { CALENDAR_COLOR_PRESETS } from '../types';
import {
  backupToJsonString,
  createOnDeviceBackup,
  parseAndValidateBackup,
  restoreOnDeviceBackup,
} from '../on-device/backup';
import { addScreensaverPhoto, listScreensaverPhotoIds, removeScreensaverPhoto } from '../on-device/blobs';
import type { IcsFeed } from '../on-device/ics-feeds';
import { isValidIcsFeedUrl } from '../on-device/ics-url';
import {
  loadWeatherLocation,
  saveWeatherLocation,
  searchWeatherLocations,
  type OnDeviceWeatherLocation,
} from '../on-device/weather';
import { useTranslation } from '../i18n';
import { downscaleBackgroundImage } from '../display/background-image';

export interface OnDeviceIcsControls {
  feeds: IcsFeed[];
  refreshing: boolean;
  addFeed: (input: { name: string; url: string; color?: string }) => Promise<IcsFeed>;
  editFeed: (id: string, patch: Partial<Pick<IcsFeed, 'name' | 'url' | 'color'>>) => Promise<void>;
  deleteFeed: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
}

interface OnDeviceSettingsProps {
  ics?: OnDeviceIcsControls;
  onConnectServer?: () => void;
}

export function OnDeviceSettings({ ics, onConnectServer }: OnDeviceSettingsProps) {
  const { t } = useTranslation();
  const [location, setLocation] = useState<OnDeviceWeatherLocation | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<OnDeviceWeatherLocation[]>([]);
  const [searchError, setSearchError] = useState('');
  const [searching, setSearching] = useState(false);

  const [feedName, setFeedName] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [feedColor, setFeedColor] = useState(CALENDAR_COLOR_PRESETS[0]);
  const [feedError, setFeedError] = useState('');
  const [feedBusy, setFeedBusy] = useState(false);

  const [photoCount, setPhotoCount] = useState(0);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupError, setBackupError] = useState('');

  useEffect(() => {
    void loadWeatherLocation().then(setLocation);
    void listScreensaverPhotoIds().then((ids) => setPhotoCount(ids.length));
  }, []);

  const runSearch = useCallback(async () => {
    setSearching(true);
    setSearchError('');
    try {
      const rows = await searchWeatherLocations(query);
      setResults(rows);
      if (rows.length === 0) setSearchError(t('settings.onDevice.weatherNoResults'));
    } catch {
      setResults([]);
      setSearchError(t('settings.onDevice.weatherSearchFailed'));
    } finally {
      setSearching(false);
    }
  }, [query, t]);

  const pickLocation = useCallback(async (row: OnDeviceWeatherLocation) => {
    await saveWeatherLocation(row);
    setLocation(row);
    setResults([]);
    setQuery('');
  }, []);

  const clearLocation = useCallback(async () => {
    await saveWeatherLocation(null);
    setLocation(null);
  }, []);

  const addFeed = useCallback(async () => {
    if (!ics) return;
    setFeedError('');
    if (!isValidIcsFeedUrl(feedUrl)) {
      setFeedError(t('settings.onDevice.icsInvalidUrl'));
      return;
    }
    setFeedBusy(true);
    try {
      await ics.addFeed({ name: feedName || t('settings.onDevice.icsDefaultName'), url: feedUrl, color: feedColor });
      setFeedName('');
      setFeedUrl('');
    } catch {
      setFeedError(t('settings.onDevice.icsAddFailed'));
    } finally {
      setFeedBusy(false);
    }
  }, [ics, feedName, feedUrl, feedColor, t]);

  const handleExport = useCallback(async () => {
    setBackupError('');
    setBackupMessage('');
    try {
      const backup = await createOnDeviceBackup();
      const blob = new Blob([backupToJsonString(backup)], { type: 'application/json' });
      const filename = `beacon-on-device-backup-${new Date().toISOString().slice(0, 10)}.json`;
      // Capacitor WebViews often need the blob: URL to stay alive after click.
      // Delay revoke; immediate revoke breaks Android/iOS downloads.
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setBackupMessage(t('settings.onDevice.backupExported'));
    } catch {
      setBackupError(t('settings.onDevice.backupExportFailed'));
    }
  }, [t]);

  const handleImport = useCallback(() => {
    setBackupError('');
    setBackupMessage('');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > 25 * 1024 * 1024) {
        setBackupError(t('settings.onDevice.backupTooLarge'));
        return;
      }
      try {
        const text = await file.text();
        const backup = parseAndValidateBackup(text);
        await restoreOnDeviceBackup(backup);
        setBackupMessage(t('settings.onDevice.backupImported'));
        setPhotoCount((await listScreensaverPhotoIds()).length);
        setLocation(await loadWeatherLocation());
        window.setTimeout(() => window.location.reload(), 600);
      } catch (err) {
        const code = err instanceof Error ? err.message : '';
        if (code === 'backup_too_large') setBackupError(t('settings.onDevice.backupTooLarge'));
        else if (code === 'unsupported_schema') setBackupError(t('settings.onDevice.backupUnsupported'));
        else setBackupError(t('settings.onDevice.backupImportFailed'));
      }
    };
    input.click();
  }, [t]);

  const handlePhotoUpload = useCallback(async (file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await downscaleBackgroundImage(file);
      await addScreensaverPhoto(dataUrl);
      setPhotoCount((await listScreensaverPhotoIds()).length);
    } catch {
      /* ignore */
    }
  }, []);

  return (
    <>
      <h2 className="settings-section-title">{t('settings.onDevice.title')}</h2>
      <p className="settings-section-desc">{t('settings.onDevice.desc')}</p>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.onDevice.weatherTitle')}</div>
        <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
          {location
            ? t('settings.onDevice.weatherCurrent', { name: location.name })
            : t('settings.onDevice.weatherNone')}
        </p>
        <div style={{ padding: '0 20px 12px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            className="settings-input settings-input--wide"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('settings.onDevice.weatherSearchPlaceholder')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void runSearch();
            }}
          />
          <button type="button" className="settings-btn settings-btn--primary" disabled={searching || !query.trim()} onClick={() => { void runSearch(); }}>
            {searching ? t('settings.onDevice.weatherSearching') : t('settings.onDevice.weatherSearch')}
          </button>
          {location && (
            <button type="button" className="settings-btn" onClick={() => { void clearLocation(); }}>
              {t('settings.onDevice.weatherClear')}
            </button>
          )}
        </div>
        {searchError && <p className="settings-row-sublabel" style={{ padding: '0 20px 8px', color: 'var(--color-danger, #ef4444)' }}>{searchError}</p>}
        {results.length > 0 && (
          <ul style={{ listStyle: 'none', margin: 0, padding: '0 20px 16px' }}>
            {results.map((row) => (
              <li key={`${row.name}-${row.latitude}-${row.longitude}`} style={{ marginBottom: 6 }}>
                <button type="button" className="settings-btn" onClick={() => { void pickLocation(row); }}>
                  {row.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {ics && (
        <div className="settings-group">
          <div className="settings-group-title">{t('settings.onDevice.icsTitle')}</div>
          <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>{t('settings.onDevice.icsDesc')}</p>
          {(ics.feeds.length === 0) && (
            <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>{t('settings.onDevice.icsEmpty')}</p>
          )}
          {ics.feeds.map((feed) => (
            <div key={feed.id} className="settings-row" style={{ alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="settings-row-label settings-row-label--stacked">
                  <span>{feed.name}</span>
                  <span className="settings-row-sublabel" style={{ wordBreak: 'break-all' }}>{feed.url}</span>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    className="settings-input"
                    defaultValue={feed.name}
                    aria-label={t('settings.onDevice.icsRename')}
                    onBlur={(e) => {
                      const name = e.target.value.trim();
                      if (name && name !== feed.name) void ics.editFeed(feed.id, { name });
                    }}
                  />
                  <select
                    className="settings-select"
                    value={feed.color}
                    aria-label={t('settings.onDevice.icsColor')}
                    onChange={(e) => { void ics.editFeed(feed.id, { color: e.target.value }); }}
                  >
                    {CALENDAR_COLOR_PRESETS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <button type="button" className="settings-btn settings-btn--danger" onClick={() => { void ics.deleteFeed(feed.id); }}>
                    {t('common.remove')}
                  </button>
                </div>
              </div>
              <span style={{ width: 14, height: 14, borderRadius: 4, background: feed.color, marginTop: 6, flexShrink: 0 }} />
            </div>
          ))}
          <div style={{ padding: '8px 20px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input
              type="text"
              className="settings-input settings-input--wide"
              placeholder={t('settings.onDevice.icsNamePlaceholder')}
              value={feedName}
              onChange={(e) => setFeedName(e.target.value)}
            />
            <input
              type="url"
              className="settings-input settings-input--wide"
              placeholder={t('settings.onDevice.icsUrlPlaceholder')}
              value={feedUrl}
              onChange={(e) => setFeedUrl(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select className="settings-select" value={feedColor} onChange={(e) => setFeedColor(e.target.value)}>
                {CALENDAR_COLOR_PRESETS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <button type="button" className="settings-btn settings-btn--primary" disabled={feedBusy || !feedUrl.trim()} onClick={() => { void addFeed(); }}>
                {t('settings.onDevice.icsAdd')}
              </button>
              <button type="button" className="settings-btn" disabled={ics.refreshing} onClick={() => { void ics.refresh(); }}>
                {ics.refreshing ? t('settings.onDevice.icsRefreshing') : t('settings.onDevice.icsRefresh')}
              </button>
            </div>
            {feedError && <p style={{ color: 'var(--color-danger, #ef4444)', margin: 0 }}>{feedError}</p>}
          </div>
        </div>
      )}

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.onDevice.photosTitle')}</div>
        <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
          {t('settings.onDevice.photosDesc', { count: photoCount })}
        </p>
        <div style={{ padding: '0 20px 16px' }}>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              void handlePhotoUpload(file);
              e.target.value = '';
            }}
          />
          {photoCount > 0 && (
            <button
              type="button"
              className="settings-btn"
              style={{ marginLeft: 8 }}
              onClick={() => {
                void (async () => {
                  const ids = await listScreensaverPhotoIds();
                  const last = ids[ids.length - 1];
                  if (last) {
                    await removeScreensaverPhoto(last);
                    setPhotoCount((await listScreensaverPhotoIds()).length);
                  }
                })();
              }}
            >
              {t('settings.onDevice.photosRemoveLast')}
            </button>
          )}
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t('settings.onDevice.backupTitle')}</div>
        <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>{t('settings.onDevice.backupDesc')}</p>
        <div style={{ padding: '0 20px 16px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="settings-btn" onClick={() => { void handleExport(); }}>
            {t('settings.onDevice.backupExport')}
          </button>
          <button type="button" className="settings-btn" onClick={handleImport}>
            {t('settings.onDevice.backupImport')}
          </button>
        </div>
        {backupMessage && <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>{backupMessage}</p>}
        {backupError && <p className="settings-row-sublabel" style={{ padding: '0 20px 8px', color: 'var(--color-danger, #ef4444)' }}>{backupError}</p>}
      </div>

      {onConnectServer && (
        <div className="settings-group">
          <div className="settings-group-title">{t('settings.onDevice.connectTitle')}</div>
          <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>{t('settings.onDevice.connectDesc')}</p>
          <div style={{ padding: '0 20px 16px' }}>
            <button
              type="button"
              className="settings-btn settings-btn--primary"
              onClick={() => {
                if (window.confirm(t('settings.onDevice.connectConfirm'))) onConnectServer();
              }}
            >
              {t('settings.onDevice.connectButton')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
