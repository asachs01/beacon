import { useState } from 'react';
import type { DirectCalendarControls } from '../hooks/useDirectCalendars';
import type { DeviceCalendarControls } from '../hooks/useDeviceCalendars';
import { CALENDAR_COLOR_PRESETS } from '../types';
import { nativeIdFromDirectCalendarId, type DirectProvider } from '../calendar-sources/direct/ids';
import { duplicateWarningNeeded } from '../calendar-sources/direct/duplicates';
import { useTranslation } from '../i18n';
import { safeErrorMessage } from '../calendar-sources/direct/redact';

interface Props {
  direct: DirectCalendarControls;
  deviceCalendars?: DeviceCalendarControls;
}

export function DirectCalendarSettings({ direct, deviceCalendars }: Props) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const deviceShown = (deviceCalendars?.availableCalendars || []).filter((cal) => {
    const nativeId = cal.id.replace(/^device:/, '');
    return deviceCalendars?.settings.enabled && deviceCalendars.settings.selectedIds.includes(nativeId);
  });

  const connectIcloud = async () => {
    setBusy(true);
    setFormError('');
    try {
      await direct.connectIcloud(email, password);
      setPassword('');
    } catch (err) {
      setFormError(safeErrorMessage(err, t('settings.onDevice.icloudConnectFailed')));
    } finally {
      setBusy(false);
    }
  };

  const renderProviderCalendars = (provider: DirectProvider) => {
    const prefix = `${provider}:`;
    const rows = direct.calendars.filter((c) => c.id.startsWith(prefix));
    const selected = direct.settings[provider].selectedIds;
    return rows.map((cal) => {
      const nativeId = nativeIdFromDirectCalendarId(cal.id) || cal.id;
      const checked = selected.length === 0 || selected.includes(nativeId);
      return (
        <div key={cal.id} className="settings-row" style={{ alignItems: 'flex-start' }}>
          <label className="settings-row-label settings-row-label--stacked" style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => {
                  const current = selected.length === 0 ? rows.map((r) => nativeIdFromDirectCalendarId(r.id) || r.id) : selected;
                  const next = e.target.checked
                    ? [...current, nativeId]
                    : current.filter((id) => id !== nativeId);
                  void direct.setSelectedIds(provider, next);
                }}
              />
              <span>{cal.name}</span>
              {cal.readOnly && (
                <span className="settings-row-sublabel">{t('settings.onDevice.deviceCalReadOnly')}</span>
              )}
            </span>
          </label>
          <select
            className="settings-select"
            value={cal.color}
            aria-label={t('settings.onDevice.deviceCalColor')}
            onChange={(e) => { void direct.setColor(provider, nativeId, e.target.value); }}
          >
            {CALENDAR_COLOR_PRESETS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      );
    });
  };

  const warn = (provider: DirectProvider) => {
    if (direct.settings[provider].hideDuplicateWarning) return null;
    const remote = direct.calendars.filter((c) => c.sourceKind === provider);
    if (!duplicateWarningNeeded({
      deviceEnabled: !!deviceCalendars?.settings.enabled,
      deviceCalendars: deviceShown,
      remoteCalendars: remote,
    })) return null;
    return (
      <p className="settings-row-sublabel" style={{ padding: '0 20px 8px', color: 'var(--color-danger, #b45309)' }}>
        {t('settings.onDevice.directDuplicateWarning')}
        {' '}
        <button type="button" className="settings-btn" onClick={() => { void direct.dismissDuplicateWarning(provider); }}>
          {t('settings.onDevice.directDuplicateDismiss')}
        </button>
      </p>
    );
  };

  if (!direct.icloudConfigured && !direct.googleConfigured && !direct.microsoftConfigured) {
    return null;
  }

  return (
    <>
      {direct.icloudConfigured && (
        <div className="settings-group">
          <div className="settings-group-title">{t('settings.onDevice.icloudTitle')}</div>
          <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
            {t('settings.onDevice.icloudDesc')}
          </p>
          <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
            {t('settings.onDevice.icloudPasswordHelp')}
          </p>
          <p className="settings-row-sublabel" style={{ padding: '0 20px 8px', color: 'var(--color-danger, #b45309)' }}>
            {t('settings.onDevice.icloudPasswordWarning')}
          </p>
          {!direct.available && (
            <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
              {t('settings.onDevice.directNativeOnly')}
            </p>
          )}
          {direct.reconnect === 'icloud' && (
            <p className="settings-row-sublabel" style={{ padding: '0 20px 8px', color: 'var(--color-danger, #ef4444)' }}>
              {t('settings.onDevice.icloudReconnect')}
            </p>
          )}
          {direct.available && !direct.settings.icloud.connected && (
            <div style={{ padding: '0 20px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input
                className="form-input"
                type="email"
                autoComplete="username"
                placeholder={t('settings.onDevice.icloudEmailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <input
                className="form-input"
                type="password"
                autoComplete="new-password"
                placeholder={t('settings.onDevice.icloudPasswordPlaceholder')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {formError && <p className="settings-row-sublabel" style={{ color: 'var(--color-danger, #ef4444)' }}>{formError}</p>}
              <button type="button" className="settings-btn settings-btn--primary" disabled={busy} onClick={() => { void connectIcloud(); }}>
                {t('settings.onDevice.icloudConnect')}
              </button>
            </div>
          )}
          {direct.settings.icloud.connected && (
            <>
              {warn('icloud')}
              <div style={{ padding: '0 20px 12px' }}>
                <button type="button" className="settings-btn" onClick={() => { void direct.disconnect('icloud'); }}>
                  {t('settings.onDevice.directDisconnect')}
                </button>
              </div>
              {renderProviderCalendars('icloud')}
            </>
          )}
        </div>
      )}

      {direct.googleConfigured && (
        <div className="settings-group">
          <div className="settings-group-title">{t('settings.onDevice.googleTitle')}</div>
          <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
            {t('settings.onDevice.googleDesc')}
          </p>
          {direct.reconnect === 'google' && (
            <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>{t('settings.onDevice.oauthReconnect')}</p>
          )}
          {direct.available && !direct.settings.google.connected && (
            <div style={{ padding: '0 20px 12px' }}>
              <button type="button" className="settings-btn settings-btn--primary" onClick={() => { void direct.connectGoogle(); }}>
                {t('settings.onDevice.googleConnect')}
              </button>
            </div>
          )}
          {direct.settings.google.connected && (
            <>
              {warn('google')}
              <div style={{ padding: '0 20px 12px' }}>
                <button type="button" className="settings-btn" onClick={() => { void direct.disconnect('google'); }}>
                  {t('settings.onDevice.directDisconnect')}
                </button>
              </div>
              {renderProviderCalendars('google')}
            </>
          )}
        </div>
      )}

      {direct.microsoftConfigured && (
        <div className="settings-group">
          <div className="settings-group-title">{t('settings.onDevice.microsoftTitle')}</div>
          <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>
            {t('settings.onDevice.microsoftDesc')}
          </p>
          {direct.reconnect === 'microsoft' && (
            <p className="settings-row-sublabel" style={{ padding: '0 20px 8px' }}>{t('settings.onDevice.oauthReconnect')}</p>
          )}
          {direct.available && !direct.settings.microsoft.connected && (
            <div style={{ padding: '0 20px 12px' }}>
              <button type="button" className="settings-btn settings-btn--primary" onClick={() => { void direct.connectMicrosoft(); }}>
                {t('settings.onDevice.microsoftConnect')}
              </button>
            </div>
          )}
          {direct.settings.microsoft.connected && (
            <>
              {warn('microsoft')}
              <div style={{ padding: '0 20px 12px' }}>
                <button type="button" className="settings-btn" onClick={() => { void direct.disconnect('microsoft'); }}>
                  {t('settings.onDevice.directDisconnect')}
                </button>
              </div>
              {renderProviderCalendars('microsoft')}
            </>
          )}
        </div>
      )}
    </>
  );
}
