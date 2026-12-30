import { useState, type FormEvent } from 'react';
import { PAIRING_DOCS_URL } from '../about-links';
import { getAddonBaseUrl } from '../api/addon-connection';
import { getIngressBasePath } from '../utils/ha-env';
import { saveDeviceSession } from '../api/device-session';
import { useTranslation } from '../i18n';

interface PairDeviceScreenProps {
  onPaired: () => void;
  /** Native add-on mode: leave pairing and choose a connection again. */
  onSwitchMode?: () => void;
  /** App Review / try-before-pairing: open the dashboard with fictional data. */
  onTryDemo?: () => void;
  /** Run entirely on this device with no Beacon server or Home Assistant. */
  onUseOnDevice?: () => void;
}

/**
 * Shown when Beacon returns 401 {error:'pairing_required'}. The family PIN
 * or the 6-digit pairing code from the add-on log pairs this browser once.
 */
export function PairDeviceScreen({ onPaired, onSwitchMode, onTryDemo, onUseOnDevice }: PairDeviceScreenProps) {
  const { t } = useTranslation();
  const [secret, setSecret] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      // Native add-on mode stores an absolute base. The browser and ingress
      // keep the relative ingress path (often empty).
      const addon = getAddonBaseUrl();
      const base = addon ? addon.replace(/\/$/, '') : getIngressBasePath();
      const res = await fetch(`${base}/beacon-auth/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret, label }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 429) {
        const minutes = Math.max(1, Math.ceil(Number(data?.retryAfter || 60) / 60));
        setError(t('pairing.locked', { minutes }));
        return;
      }
      if (!res.ok || !data?.token) {
        setError(t('pairing.failed'));
        return;
      }
      await saveDeviceSession(String(data.token));
      onPaired();
    } catch {
      setError(t('pairing.network'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pair-device">
      <form className="pair-device-card" onSubmit={submit}>
        <h1 className="pair-device-title">{t('pairing.title')}</h1>
        <p className="pair-device-subtitle">{t('pairing.subtitle')}</p>
        <div className="pair-device-help">
          <p className="pair-device-help-title">{t('pairing.helpTitle')}</p>
          <ul className="pair-device-help-list">
            <li>{t('pairing.helpAddon')}</li>
            <li>
              <span>{t('pairing.helpDockerLabel')}</span>{' '}
              <code className="pair-device-help-code">{t('pairing.helpDockerCommand')}</code>
            </li>
            <li>{t('pairing.helpPaired')}</li>
          </ul>
          <a
            className="pair-device-help-docs"
            href={PAIRING_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('pairing.helpDocs')}
          </a>
        </div>
        <label className="pair-device-field">
          <span>{t('pairing.secretLabel')}</span>
          <input
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            required
          />
        </label>
        <label className="pair-device-field">
          <span>{t('pairing.labelLabel')}</span>
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder={t('pairing.labelPlaceholder')}
            autoComplete="off"
            maxLength={80}
          />
        </label>
        {error && <p className="pair-device-error" role="alert">{error}</p>}
        <button type="submit" className="settings-btn pair-device-submit" disabled={busy || secret.trim() === ''}>
          {busy ? t('pairing.working') : t('pairing.submit')}
        </button>
        {onSwitchMode && (
          <button
            type="button"
            className="settings-btn"
            onClick={() => {
              if (window.confirm(t('settings.about.disconnectConfirm'))) onSwitchMode();
            }}
          >
            {t('settings.about.disconnect')}
          </button>
        )}
        {onUseOnDevice && (
          <button type="button" className="settings-btn" onClick={onUseOnDevice}>
            {t('onboarding.onDeviceChoice')}
          </button>
        )}
        {onTryDemo && (
          <button type="button" className="settings-btn" onClick={onTryDemo}>
            {t('onboarding.tryDemo')}
          </button>
        )}
      </form>
    </div>
  );
}
