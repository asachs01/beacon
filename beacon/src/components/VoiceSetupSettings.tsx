import { Fragment, useCallback, useEffect, useState } from 'react';
import { getIngressBasePath } from '../utils/ha-env';
import { useTranslation } from '../i18n';

interface VoiceFile {
  id: string;
  filename: string;
  destination: string;
}

interface VoiceSetup {
  token: string;
  secretsLine: string;
  includeLine: string;
  files: VoiceFile[];
}

const FILE_LABELS: Record<string, 'settings.voice.downloadEn' | 'settings.voice.downloadDe' | 'settings.voice.downloadIntents'> = {
  'sentences-en': 'settings.voice.downloadEn',
  'sentences-de': 'settings.voice.downloadDe',
  intents: 'settings.voice.downloadIntents',
};

/** Settings → Voice. The token stays masked until the signed-in person reveals it. */
export function VoiceSetupSettings() {
  const { t } = useTranslation();
  const [setup, setSetup] = useState<VoiceSetup | null>(null);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState('');

  const load = useCallback(async () => {
    const base = getIngressBasePath();
    try {
      const res = await fetch(`${base}/beacon-api/voice-setup`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.status === 404 || !data || typeof data.token !== 'string') {
        setUnavailable(true);
        return;
      }
      if (!res.ok) {
        setError(t('settings.voice.loadFailed'));
        return;
      }
      setUnavailable(false);
      setSetup({
        token: data.token,
        secretsLine: String(data.secretsLine || ''),
        includeLine: String(data.includeLine || ''),
        files: Array.isArray(data.files) ? data.files : [],
      });
    } catch {
      setUnavailable(true);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function copy(value: string, which: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
    } catch {
      setCopied('');
    }
  }

  const base = getIngressBasePath();
  const maskedLine = 'beacon_token: "Bearer ••••••••"';

  return (
    <>
      <h2 className="settings-section-title">{t('settings.voice.title')}</h2>
      <p className="settings-section-desc">{t('settings.voice.desc')}</p>
      {unavailable && <p className="settings-section-desc">{t('settings.voice.unavailable')}</p>}
      {setup && (
        <>
          <div className="settings-group">
            <div className="settings-row" style={{ alignItems: 'flex-start' }}>
              <div>
                <div className="settings-row-label">{t('settings.voice.tokenLabel')}</div>
                <div className="settings-row-sublabel">{t('settings.voice.tokenSublabel')}</div>
              </div>
            </div>
            <div className="settings-token-reveal">
              <input
                className="settings-input settings-token-value"
                readOnly
                type="text"
                value={revealed ? setup.token : '••••••••'}
                autoComplete="off"
                spellCheck={false}
                aria-label={t('settings.voice.tokenLabel')}
              />
              <button type="button" className="settings-btn" onClick={() => setRevealed((value) => !value)}>
                {revealed ? t('settings.voice.hide') : t('settings.voice.show')}
              </button>
              <button type="button" className="settings-btn" onClick={() => { void copy(setup.token, 'token'); }}>
                {copied === 'token' ? t('settings.voice.copied') : t('settings.voice.copyToken')}
              </button>
            </div>
            <div className="settings-token-reveal">
              <div className="settings-row-label">{t('settings.voice.secretsLabel')}</div>
              <input
                className="settings-input settings-token-value"
                readOnly
                value={revealed ? setup.secretsLine : maskedLine}
                aria-label={t('settings.voice.secretsLabel')}
              />
              <button type="button" className="settings-btn" onClick={() => { void copy(setup.secretsLine, 'line'); }}>
                {copied === 'line' ? t('settings.voice.copied') : t('settings.voice.copyLine')}
              </button>
            </div>
          </div>

          <h3 className="settings-section-title">{t('settings.voice.filesTitle')}</h3>
          <p className="settings-section-desc">{t('settings.voice.filesDesc')}</p>
          <div className="settings-group">
            {setup.files.map((file) => (
              <div className="settings-row" key={file.id}>
                <div>
                  <div className="settings-row-label">
                    {FILE_LABELS[file.id] ? t(FILE_LABELS[file.id]) : file.filename}
                  </div>
                  <div className="settings-row-sublabel">
                    {/* Break a long path after a slash, not inside the file name. */}
                    {file.destination.split('/').map((part, index) => (
                      <Fragment key={index}>{index > 0 && <>/<wbr /></>}{part}</Fragment>
                    ))}
                  </div>
                </div>
                <a className="settings-btn" href={`${base}/beacon-api/voice-files/${encodeURIComponent(file.id)}`}>
                  {t('settings.voice.download')}
                </a>
              </div>
            ))}
            <div className="settings-token-reveal">
              <div className="settings-row-label">{t('settings.voice.includeLabel')}</div>
              <div className="settings-row-sublabel">{t('settings.voice.includeHint')}</div>
              <input
                className="settings-input settings-token-value"
                readOnly
                value={setup.includeLine}
                aria-label={t('settings.voice.includeLabel')}
              />
              <button type="button" className="settings-btn" onClick={() => { void copy(setup.includeLine, 'include'); }}>
                {copied === 'include' ? t('settings.voice.copied') : t('settings.voice.copyLine')}
              </button>
            </div>
          </div>
        </>
      )}
      {error && <p className="pair-device-error" role="alert">{error}</p>}
    </>
  );
}
