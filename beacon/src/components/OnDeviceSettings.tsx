import { useCallback, useEffect, useState } from 'react';
import type { DeviceCalendarControls } from '../hooks/useDeviceCalendars';
import type { DirectCalendarControls } from '../hooks/useDirectCalendars';
import { DirectCalendarSettings } from './DirectCalendarSettings';
import { DirectPhotoSettings } from './DirectPhotoSettings';
import { CALENDAR_COLOR_PRESETS } from '../types';
import { nativeIdFromDeviceCalendarId } from '../calendar-sources/types';
import { exportOnDeviceBackupFile, importOnDeviceBackupFile } from '../on-device/backup-io';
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
import { OpenMeteoCredit } from './OpenMeteoCredit';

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
  deviceCalendars?: DeviceCalendarControls;
  directCalendars?: DirectCalendarControls;
  onConnectServer?: () => void;
}

export function OnDeviceSettings({ ics, deviceCalendars, directCalendars, onConnectServer }: OnDeviceSettingsProps) {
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
    const result = await exportOnDeviceBackupFile();
    if (result.ok) {
      setBackupMessage(t('settings.onDevice.backupExported'));
      return;
    }
    if (result.error === 'share_cancelled') {
      // User dismissed the share sheet — do not claim success.
      return;
    }
    setBackupError(t('settings.onDevice.backupExportFailed'));
  }, [t]);

  const handleImport = useCallback(() => {
    setBackupError('');
    setBackupMessage('');
    void (async () => {
      const result = await importOnDeviceBackupFile();
      if (result.ok) {
        setBackupMessage(t('settings.onDevice.backupImported'));
        setPhotoCount((await listScreensaverPhotoIds()).length);
        setLocation(await loadWeatherLocation());
        window.setTimeout(() => window.location.reload(), 600);
        return;
      }
      if (result.error === 'cancelled') return;
      if (result.error === 'backup_too_large') setBackupError(t('settings.onDevice.backupTooLarge'));
      else if (result.error === 'unsupported_schema') setBackupError(t('settings.onDevice.backupUnsupported'));
      else setBackupError(t('settings.onDevice.backupImportFailed'));
    })();
  }, [t]);

  const handlePhotoUpload = useCallback(async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      for (const file of Array.from(files)) {
        const dataUrl = await downscaleBackgroundImage(file);
        await addScreensaverPhoto(dataUrl);
      }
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
        <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
          <OpenMeteoCredit />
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

      {deviceCalendars && (
        <div className="settings-group">
          <div className="settings-group-title">{t('settings.onDevice.deviceCalTitle')}</div>
          <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
            {t('settings.onDevice.deviceCalDesc')}
          </p>
          {!deviceCalendars.available && (
            <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
              {t('settings.onDevice.deviceCalUnavailable')}
            </p>
          )}
          {deviceCalendars.available && deviceCalendars.access === 'denied' && (
            <p className="settings-row-sublabel" style={{ padding: '0 20px 8px', color: 'var(--color-danger, #ef4444)' }}>
              {t('settings.onDevice.deviceCalPermissionDenied')}
            </p>
          )}
          {deviceCalendars.available && deviceCalendars.access === 'writeOnly' && (
            <p className="settings-row-sublabel" style={{ padding: '0 20px 8px', color: 'var(--color-danger, #ef4444)' }}>
              {t('settings.onDevice.deviceCalWriteOnly')}
            </p>
          )}
          {deviceCalendars.available && deviceCalendars.access === 'prompt' && !deviceCalendars.settings.enabled && (
            <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
              {t('settings.onDevice.deviceCalPermissionNeeded')}
            </p>
          )}
          {deviceCalendars.available && (
            <div style={{ padding: '0 20px 12px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {!deviceCalendars.settings.enabled ? (
                <button
                  type="button"
                  className="settings-btn settings-btn--primary"
                  onClick={() => { void deviceCalendars.enable(); }}
                >
                  {t('settings.onDevice.deviceCalEnable')}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={() => { void deviceCalendars.disable(); }}
                  >
                    {t('settings.onDevice.deviceCalDisable')}
                  </button>
                  <button
                    type="button"
                    className="settings-btn"
                    disabled={deviceCalendars.refreshing}
                    onClick={() => { void deviceCalendars.refresh(); }}
                  >
                    {deviceCalendars.refreshing
                      ? t('settings.onDevice.deviceCalRefreshing')
                      : t('settings.onDevice.deviceCalRefresh')}
                  </button>
                </>
              )}
            </div>
          )}
          {deviceCalendars.available && deviceCalendars.settings.enabled && deviceCalendars.access === 'granted' && (
            <>
              {deviceCalendars.availableCalendars.length === 0 && (
                <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
                  {t('settings.onDevice.deviceCalEmpty')}
                </p>
              )}
              {deviceCalendars.availableCalendars.map((cal) => {
                const nativeId = nativeIdFromDeviceCalendarId(cal.id) || cal.id;
                const checked = deviceCalendars.settings.selectedIds.includes(nativeId);
                return (
                  <div key={cal.id} className="settings-row" style={{ alignItems: 'flex-start' }}>
                    <label className="settings-row-label settings-row-label--stacked" style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...deviceCalendars.settings.selectedIds, nativeId]
                              : deviceCalendars.settings.selectedIds.filter((id) => id !== nativeId);
                            void deviceCalendars.setSelectedIds(next);
                          }}
                        />
                        <span>{cal.name}</span>
                        {cal.readOnly && (
                          <span className="settings-row-sublabel">{t('settings.onDevice.deviceCalReadOnly')}</span>
                        )}
                      </span>
                      {cal.accountLabel && (
                        <span className="settings-row-sublabel">{cal.accountLabel}</span>
                      )}
                    </label>
                    <select
                      className="settings-select"
                      value={cal.color}
                      aria-label={t('settings.onDevice.deviceCalColor')}
                      onChange={(e) => { void deviceCalendars.setColor(nativeId, e.target.value); }}
                    >
                      {CALENDAR_COLOR_PRESETS.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <span style={{ width: 14, height: 14, borderRadius: 4, background: cal.color, marginTop: 6, flexShrink: 0 }} />
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}

      {directCalendars && (
        <DirectCalendarSettings direct={directCalendars} deviceCalendars={deviceCalendars} />
      )}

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
            className="form-input"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            onChange={(e) => {
              void handlePhotoUpload(e.target.files);
              e.target.value = '';
            }}
          />
          <DirectPhotoSettings onPhotosChanged={() => {
            void listScreensaverPhotoIds().then((ids) => setPhotoCount(ids.length));
          }} />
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
