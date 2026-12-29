import { useCallback, useEffect, useState } from 'react';
import { getIngressBasePath } from '../utils/ha-env';
import { useTranslation } from '../i18n';

interface ScreenSettings {
  allowPopIn: boolean;
  cameraEnabled: boolean;
  kid: boolean;
  showCallButton: boolean;
}

/** Fired after a screen's Pop In and Call settings are saved on the add-on. */
export const INTERCOM_SCREEN_EVENT = 'beacon-intercom-screen';

interface DeviceRow {
  id: string;
  label: string;
  kind?: string;
  current?: boolean;
}

interface ScreenRow {
  id: string;
  label: string;
  current: boolean;
  screen: ScreenSettings;
}

function asScreen(value: unknown): ScreenSettings {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    allowPopIn: source.allowPopIn === true,
    cameraEnabled: source.cameraEnabled !== false,
    kid: source.kid === true,
    showCallButton: source.showCallButton !== false,
  };
}

/**
 * Per-screen Pop In and Call settings. Values are read from and written to
 * the Beacon add-on. This component does not open the camera.
 */
export function IntercomSettings() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<ScreenRow[] | null>(null);
  const [canEditOthers, setCanEditOthers] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    const base = getIngressBasePath();
    try {
      const [devicesRes, configRes] = await Promise.all([
        fetch(`${base}/beacon-auth/devices`, { cache: 'no-store' }),
        fetch(`${base}/beacon-api/intercom/config`, { cache: 'no-store' }),
      ]);
      if (configRes.status === 401 || configRes.status === 404) {
        setUnavailable(true);
        return;
      }
      const config = await configRes.json().catch(() => null);
      if (!configRes.ok || !config) {
        setError(t('settings.intercom.loadFailed'));
        return;
      }
      const devicesBody = devicesRes.ok ? await devicesRes.json().catch(() => null) : null;
      const devices: DeviceRow[] = Array.isArray(devicesBody?.devices) ? devicesBody.devices : [];
      const editOthers = config.canEditOthers === true;
      setCanEditOthers(editOthers);
      const next: ScreenRow[] = [];
      if (typeof config.deviceId === 'string' && config.screen) {
        const self = devices.find((device) => device.id === config.deviceId);
        next.push({
          id: config.deviceId,
          label: self?.label || t('settings.intercom.thisScreen'),
          current: true,
          screen: asScreen(config.screen),
        });
      }
      if (editOthers) {
        const others = devices.filter((device) => device.kind !== 'token' && device.id !== config.deviceId);
        const loaded = await Promise.all(others.map(async (device) => {
          const res = await fetch(`${base}/beacon-api/intercom/config?deviceId=${encodeURIComponent(device.id)}`, {
            cache: 'no-store',
          });
          const body = await res.json().catch(() => null);
          if (!res.ok || !body?.screen) return null;
          return {
            id: device.id,
            label: device.label,
            current: device.current === true,
            screen: asScreen(body.screen),
          };
        }));
        for (const row of loaded) {
          if (row) next.push(row);
        }
      }
      setUnavailable(false);
      setRows(next);
    } catch {
      setUnavailable(true);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(deviceId: string, patch: Partial<ScreenSettings>) {
    setNotice('');
    setError('');
    const base = getIngressBasePath();
    const res = await fetch(`${base}/beacon-api/intercom/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, ...patch }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.screen) {
      setError(t('settings.intercom.saveFailed'));
      return;
    }
    const screen = asScreen(data.screen);
    setRows((current) => (current || []).map((row) => (row.id === deviceId ? { ...row, screen } : row)));
    setNotice(t('settings.intercom.saved'));
    window.dispatchEvent(new CustomEvent(INTERCOM_SCREEN_EVENT, { detail: { deviceId, screen } }));
  }

  return (
    <>
      <h2 className="settings-section-title" style={{ marginTop: 32 }}>{t('settings.intercom.title')}</h2>
      <p className="settings-section-desc">{t('settings.intercom.desc')}</p>
      {unavailable && <p className="settings-section-desc">{t('settings.intercom.unavailable')}</p>}
      {rows && rows.length > 0 && (
        <div className="settings-group">
          {rows.map((row) => (
            <div key={row.id}>
              <div className="settings-row">
                <div>
                  <div className="settings-row-label settings-row-label--stacked">
                    <span>{row.label}</span>
                    {row.current ? (
                      <span className="settings-row-meta">{t('settings.intercom.thisScreen')}</span>
                    ) : null}
                  </div>
                  {!row.current && canEditOthers && (
                    <div className="settings-row-sublabel">{t('settings.intercom.otherScreens')}</div>
                  )}
                </div>
              </div>
              <SettingToggle
                label={t('settings.intercom.allowPopIn')}
                hint={row.current
                  ? t('settings.intercom.allowPopInHint')
                  : `${t('settings.intercom.allowPopInHint')} ${t('settings.intercom.remoteOffOnly')}`}
                checked={row.screen.allowPopIn}
                disabled={!row.current && !row.screen.allowPopIn}
                onChange={(allowPopIn) => { void save(row.id, { allowPopIn }); }}
              />
              <SettingToggle
                label={t('settings.intercom.camera')}
                hint={row.current
                  ? t('settings.intercom.cameraHint')
                  : `${t('settings.intercom.cameraHint')} ${t('settings.intercom.remoteOffOnly')}`}
                checked={row.screen.cameraEnabled}
                disabled={!row.current && !row.screen.cameraEnabled}
                onChange={(cameraEnabled) => { void save(row.id, { cameraEnabled }); }}
              />
              <SettingToggle
                label={t('settings.intercom.showCallButton')}
                hint={t('settings.intercom.showCallButtonHint')}
                checked={row.screen.showCallButton}
                onChange={(showCallButton) => { void save(row.id, { showCallButton }); }}
              />
              {row.current && row.screen.kid && (
                <p className="settings-section-desc">{t('settings.intercom.kidHint')}</p>
              )}
              {!row.current && canEditOthers && (
                <SettingToggle
                  label={t('settings.intercom.kid')}
                  hint={t('settings.intercom.kidHint')}
                  checked={row.screen.kid}
                  onChange={(kid) => { void save(row.id, { kid }); }}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {notice && <p className="settings-section-desc" role="status">{notice}</p>}
      {error && <p className="pair-device-error" role="alert">{error}</p>}
    </>
  );
}

function SettingToggle({
  label,
  hint,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="settings-row">
      <div>
        <div className="settings-row-label">{label}</div>
        <div className="settings-row-sublabel">{hint}</div>
      </div>
      <label className="settings-toggle">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="settings-toggle-track" />
        <span className="settings-toggle-thumb" />
      </label>
    </div>
  );
}
