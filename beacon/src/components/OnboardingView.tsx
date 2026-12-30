import { useState, useCallback } from 'react';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { ArrowRight, Check, ExternalLink, Key, LogIn, Server, Smartphone } from 'lucide-react';
import beaconLogo from '../assets/beacon-app-icon.svg';
import { isMixedContentUrl } from '../api/addon-connection';
import { useTranslation, type TranslationKey } from '../i18n';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface OnboardingViewProps {
  onComplete: (haUrl: string, haToken: string) => void;
  onOAuthStart?: (haUrl: string) => void;
  /** Native add-on path. The URL has already answered GET /health. */
  onAddonConnect?: (addonUrl: string) => void;
  /** App Review / try-before-pairing: open the dashboard with fictional data. */
  onTryDemo?: () => void;
  /** Run entirely on this device with no Beacon server or Home Assistant. */
  onUseOnDevice?: () => void;
}

type Step = 1 | 2 | 3 | 'addon';

// ---------------------------------------------------------------------------
// Styles (inline, using CSS custom properties from the app theme)
// ---------------------------------------------------------------------------

const styles = {
  wrapper: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100dvh',
    background: 'var(--bg-primary)',
    fontFamily: 'var(--font-family-body)',
    padding: 20,
  } as React.CSSProperties,

  container: {
    width: '100%',
    maxWidth: 480,
    padding: 40,
    background: 'var(--bg-surface)',
    borderRadius: 'var(--radius-xl)',
    boxShadow: 'var(--shadow-lg)',
    border: '1px solid var(--border)',
  } as React.CSSProperties,

  logo: {
    width: 72,
    height: 72,
    marginBottom: 24,
  } as React.CSSProperties,

  heading: {
    fontFamily: 'var(--font-family-heading)',
    fontSize: '1.75rem',
    fontWeight: 700,
    color: 'var(--text-primary)',
    margin: '0 0 8px',
  } as React.CSSProperties,

  subtext: {
    fontSize: '0.95rem',
    color: 'var(--text-secondary)',
    margin: '0 0 32px',
    lineHeight: 1.5,
  } as React.CSSProperties,

  stepIndicator: {
    display: 'flex',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 32,
  } as React.CSSProperties,

  stepDot: (active: boolean, completed: boolean): React.CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: completed
      ? 'var(--accent)'
      : active
        ? 'var(--accent)'
        : 'var(--border)',
    opacity: active || completed ? 1 : 0.5,
    transition: 'all var(--transition)',
  }),

  primaryButton: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    padding: '14px 24px',
    background: 'var(--accent)',
    color: 'var(--color-on-accent, #fff)',
    border: 'none',
    borderRadius: 'var(--radius-md)',
    fontFamily: 'var(--font-family-body)',
    fontSize: '0.95rem',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all var(--transition)',
  } as React.CSSProperties,

  primaryButtonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
  } as React.CSSProperties,

  input: {
    width: '100%',
    padding: '12px 16px',
    background: 'var(--bg-primary)',
    color: 'var(--text-primary)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-md)',
    fontFamily: 'var(--font-family-body)',
    fontSize: '0.9rem',
    outline: 'none',
    transition: 'border-color var(--transition)',
    boxSizing: 'border-box' as const,
  } as React.CSSProperties,

  inputError: {
    borderColor: '#ef4444',
  } as React.CSSProperties,

  label: {
    display: 'block',
    fontSize: '0.8rem',
    fontWeight: 600,
    color: 'var(--text-secondary)',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.05em',
    marginBottom: 8,
  } as React.CSSProperties,

  errorText: {
    fontSize: '0.82rem',
    color: '#ef4444',
    marginTop: 8,
    lineHeight: 1.4,
  } as React.CSSProperties,

  card: (selected: boolean): React.CSSProperties => ({
    padding: 20,
    background: selected ? 'var(--bg-today)' : 'var(--bg-primary)',
    border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
    borderRadius: 'var(--radius-lg)',
    cursor: 'pointer',
    transition: 'all var(--transition)',
  }),

  cardTitle: {
    display: 'flex',
    alignItems: 'center',
    // Flex gap is ignored on Android WebView < 84 — icon uses marginRight.
    gap: 0,
    fontSize: '0.95rem',
    fontWeight: 600,
    color: 'var(--text-primary)',
    margin: 0,
  } as React.CSSProperties,

  cardTitleIcon: {
    flexShrink: 0,
    marginRight: 10,
  } as React.CSSProperties,

  cardDesc: {
    fontSize: '0.82rem',
    color: 'var(--text-secondary)',
    margin: '8px 0 0',
    lineHeight: 1.5,
  } as React.CSSProperties,

  hint: {
    fontSize: '0.78rem',
    color: 'var(--text-secondary)',
    margin: '12px 0 0',
    lineHeight: 1.5,
    padding: '10px 12px',
    background: 'var(--bg-primary)',
    borderRadius: 'var(--radius-sm)',
  } as React.CSSProperties,

  secondaryButton: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    padding: '12px 24px',
    background: 'transparent',
    color: 'var(--color-brand-text, var(--accent))',
    border: '1px solid var(--accent)',
    borderRadius: 'var(--radius-md)',
    fontFamily: 'var(--font-family-body)',
    fontSize: '0.9rem',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all var(--transition)',
  } as React.CSSProperties,
} as const;

type Translate = (key: TranslationKey, vars?: Record<string, string | number>) => string;

// CapacitorHttp uses the native HTTP stack and returns a real status. It does
// not require plugins.CapacitorHttp.enabled, which would patch window.fetch
// for the whole app. Leave that flag off.
async function nativeApiStatus(url: string, path = '/api/'): Promise<number | null> {
  try {
    const response = await CapacitorHttp.get({ url: `${url}${path}` });
    return typeof response.status === 'number' ? response.status : null;
  } catch {
    return null;
  }
}

function messageForHttpStatus(status: number, t: Translate): string {
  // 200/401 only reach here after the WebView fetch threw. The server is up
  // and the failure is CORS. A status the WebView could read never takes this
  // branch for those codes: that path treats them as a successful connection.
  if (status === 200 || status === 401) {
    return t('onboarding.corsBlocked', { origin: window.location.origin });
  }
  if (status === 400) return t('onboarding.proxyRejected');
  if (status === 403) return t('onboarding.forbidden');
  return t('onboarding.connectionFailed', { status });
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function OnboardingView({ onComplete, onOAuthStart, onAddonConnect, onTryDemo, onUseOnDevice }: OnboardingViewProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>(1);
  const [haUrl, setHaUrl] = useState('');
  const [addonUrl, setAddonUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [connecting, setConnecting] = useState(false);

  const [authMethod, setAuthMethod] = useState<'token' | 'oauth' | null>(null);
  const [token, setToken] = useState('');
  const [tokenError, setTokenError] = useState('');

  // ---- URL validation ----
  const isValidUrl = useCallback((url: string): boolean => {
    const trimmed = url.trim();
    return trimmed.startsWith('http://') || trimmed.startsWith('https://');
  }, []);

  // ---- Test HA connection ----
  const testConnection = useCallback(async () => {
    const trimmed = haUrl.trim().replace(/\/+$/, '');
    if (!isValidUrl(trimmed)) {
      setUrlError(t('onboarding.urlError'));
      return;
    }
    setUrlError('');
    setConnecting(true);
    try {
      // GET /api/ with no Authorization header. Home Assistant's APIStatusView
      // only registers get, so HEAD /api/ is aiohttp's 405 and that response
      // has no CORS headers. The WebView then throws even when
      // cors_allowed_origins is already correct. A readable 200 or 401 means
      // Home Assistant is reachable (401 is expected without a token).
      const response = await fetch(`${trimmed}/api/`, { method: 'GET' });
      if (response.ok || response.status === 401) {
        setHaUrl(trimmed);
        setStep(3);
      } else {
        setUrlError(messageForHttpStatus(response.status, t));
      }
    } catch {
      // A CORS block and an unreachable host both throw here. So do HTTP
      // errors that omit CORS headers (proxy 400, IP ban 403, proxy 404/5xx):
      // the WebView cannot tell them apart.
      if (Capacitor.isNativePlatform()) {
        const status = await nativeApiStatus(trimmed);
        setUrlError(status === null ? t('onboarding.notReachable') : messageForHttpStatus(status, t));
      } else {
        // The browser still cannot read the status. An opaque no-cors GET
        // resolves whenever something answered, which is usually CORS or a
        // proxy rejection.
        let answered = false;
        try {
          await fetch(`${trimmed}/api/`, { method: 'GET', mode: 'no-cors' });
          answered = true;
        } catch {
          answered = false;
        }
        setUrlError(
          answered
            ? t('onboarding.corsOrProxy', { origin: window.location.origin })
            : t('onboarding.notReachable'),
        );
      }
    } finally {
      setConnecting(false);
    }
  }, [haUrl, isValidUrl, t]);

  // GET /health, not HEAD. A readable 200 means this URL is Beacon.
  // Failures reuse the Home Assistant probe messages: unreachable (including
  // a wrong port), CORS, proxy, and forbidden. Mixed content is only the web
  // build: an HTTPS page calling an HTTP URL. Native shells allow that
  // request (Android allowMixedContent and usesCleartextTraffic), so a thrown
  // fetch there falls through to the CapacitorHttp status probe. The direct
  // Home Assistant probe never checks mixed content; it already does this.
  const probeAddon = useCallback(async () => {
    const trimmed = addonUrl.trim().replace(/\/+$/, '');
    if (!isValidUrl(trimmed)) {
      setUrlError(t('onboarding.urlError'));
      return;
    }
    setUrlError('');
    setConnecting(true);
    const target = `${trimmed}/health`;
    try {
      const response = await fetch(target, { method: 'GET' });
      if (response.ok) {
        setAddonUrl(trimmed);
        onAddonConnect?.(trimmed);
        return;
      }
      setUrlError(response.status === 404 ? t('onboarding.notReachable') : messageForHttpStatus(response.status, t));
    } catch {
      if (!Capacitor.isNativePlatform() && isMixedContentUrl(trimmed)) {
        setUrlError(t('onboarding.mixedContent'));
        return;
      }
      if (Capacitor.isNativePlatform()) {
        const status = await nativeApiStatus(trimmed, '/health');
        if (status === null || status === 404) setUrlError(t('onboarding.notReachable'));
        else setUrlError(messageForHttpStatus(status, t));
      } else {
        let answered = false;
        try {
          await fetch(target, { method: 'GET', mode: 'no-cors' });
          answered = true;
        } catch {
          answered = false;
        }
        setUrlError(
          answered
            ? t('onboarding.corsOrProxy', { origin: window.location.origin })
            : t('onboarding.notReachable'),
        );
      }
    } finally {
      setConnecting(false);
    }
  }, [addonUrl, isValidUrl, onAddonConnect, t]);

  // ---- Complete setup ----
  const handleComplete = useCallback(() => {
    if (!token.trim()) {
      setTokenError(t('onboarding.tokenRequired'));
      return;
    }
    setTokenError('');
    onComplete(haUrl, token.trim());
  }, [haUrl, token, onComplete, t]);

  // ---- Render steps ----

  const renderStepIndicator = () => {
    if (step === 'addon') return null;
    const current = step;
    return (
      <div style={styles.stepIndicator}>
        {[1, 2, 3].map((s) => (
          <div
            key={s}
            style={styles.stepDot(s === current, s < current)}
          />
        ))}
      </div>
    );
  };

  const renderModeChoice = () => (
    <div>
      <div style={{ textAlign: 'center' }}>
        <img src={beaconLogo} alt="Beacon" style={styles.logo} />
        <h1 style={styles.heading}>{t('onboarding.welcome')}</h1>
        <p style={styles.subtext}>{t('onboarding.chooseDesc')}</p>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <button
          type="button"
          style={{ ...styles.card(false), width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit' }}
          onClick={() => {
            setUrlError('');
            setStep('addon');
          }}
        >
          <h2 style={styles.cardTitle}>
            <Server size={18} color="var(--color-brand-text, var(--accent))" style={styles.cardTitleIcon} />
            {t('onboarding.addonChoice')}
          </h2>
          <p style={styles.cardDesc}>{t('onboarding.addonChoiceDesc')}</p>
        </button>
        <button
          type="button"
          style={{ ...styles.card(false), width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit' }}
          onClick={() => {
            setUrlError('');
            setStep(2);
          }}
        >
          <h2 style={styles.cardTitle}>
            <LogIn size={18} color="var(--color-brand-text, var(--accent))" style={styles.cardTitleIcon} />
            {t('onboarding.directChoice')}
          </h2>
          <p style={styles.cardDesc}>{t('onboarding.directChoiceDesc')}</p>
        </button>
        {onUseOnDevice && (
          <button
            type="button"
            style={{ ...styles.card(false), width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit' }}
            onClick={onUseOnDevice}
          >
            <h2 style={styles.cardTitle}>
              <Smartphone size={18} color="var(--color-brand-text, var(--accent))" style={styles.cardTitleIcon} />
              {t('onboarding.onDeviceChoice')}
            </h2>
            <p style={styles.cardDesc}>{t('onboarding.onDeviceChoiceDesc')}</p>
          </button>
        )}
        {onTryDemo && (
          <button
            type="button"
            style={{ ...styles.secondaryButton, marginTop: 8 }}
            onClick={onTryDemo}
          >
            {t('onboarding.tryDemo')}
          </button>
        )}
        {onTryDemo && (
          <p style={{ ...styles.hint, marginTop: 12, textAlign: 'center' }}>
            {t('onboarding.tryDemoHint')}
          </p>
        )}
      </div>
    </div>
  );

  const renderAddonStep = () => (
    <div>
      <h1 style={{ ...styles.heading, textAlign: 'center' }}>{t('onboarding.addonTitle')}</h1>
      <p style={{ ...styles.subtext, textAlign: 'center' }}>{t('onboarding.addonDesc')}</p>
      <div style={{ marginBottom: 24 }}>
        <label style={styles.label}>{t('onboarding.addonUrl')}</label>
        <input
          type="url"
          placeholder={t('onboarding.addonUrlPlaceholder')}
          value={addonUrl}
          onChange={(e) => {
            setAddonUrl(e.target.value);
            if (urlError) setUrlError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void probeAddon();
          }}
          style={{
            ...styles.input,
            ...(urlError ? styles.inputError : {}),
          }}
        />
        {urlError && <p style={styles.errorText}>{urlError}</p>}
      </div>
      <button
        type="button"
        style={{
          ...styles.primaryButton,
          ...(connecting || !addonUrl.trim() ? styles.primaryButtonDisabled : {}),
        }}
        disabled={connecting || !addonUrl.trim()}
        onClick={() => void probeAddon()}
      >
        {connecting ? t('onboarding.connecting') : t('onboarding.connect')}
        {!connecting && <ArrowRight size={18} />}
      </button>
      <button
        type="button"
        style={{ ...styles.secondaryButton, marginTop: 12 }}
        onClick={() => {
          setUrlError('');
          setStep(1);
        }}
      >
        {t('onboarding.back')}
      </button>
    </div>
  );

  const renderStep1 = () => (
    Capacitor.isNativePlatform() ? renderModeChoice() : (
    <div style={{ textAlign: 'center' }}>
      <img src={beaconLogo} alt="Beacon" style={styles.logo} />
      <h1 style={styles.heading}>{t('onboarding.welcome')}</h1>
      <p style={styles.subtext}>{t('onboarding.welcomeDesc')}</p>
      <button
        style={styles.primaryButton}
        onClick={() => setStep(2)}
      >
        {t('onboarding.getStarted')}
        <ArrowRight size={18} />
      </button>
    </div>
    )
  );

  const renderStep2 = () => (
    <div>
      <h1 style={{ ...styles.heading, textAlign: 'center' }}>{t('onboarding.connectTitle')}</h1>
      <p style={{ ...styles.subtext, textAlign: 'center' }}>
        {t('onboarding.connectDesc')}
      </p>

      <div style={{ marginBottom: 24 }}>
        <label style={styles.label}>{t('onboarding.haUrl')}</label>
        <input
          type="url"
          placeholder={t('onboarding.haUrlPlaceholder')}
          value={haUrl}
          onChange={(e) => {
            setHaUrl(e.target.value);
            if (urlError) setUrlError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') testConnection();
          }}
          style={{
            ...styles.input,
            ...(urlError ? styles.inputError : {}),
          }}
        />
        {urlError && <p style={styles.errorText}>{urlError}</p>}
      </div>

      <button
        style={{
          ...styles.primaryButton,
          ...(connecting || !haUrl.trim() ? styles.primaryButtonDisabled : {}),
        }}
        disabled={connecting || !haUrl.trim()}
        onClick={testConnection}
      >
        {connecting ? t('onboarding.connecting') : t('onboarding.connect')}
        {!connecting && <ArrowRight size={18} />}
      </button>
    </div>
  );

  const renderStep3 = () => (
    <div>
      <h1 style={{ ...styles.heading, textAlign: 'center' }}>{t('onboarding.authTitle')}</h1>
      <p style={{ ...styles.subtext, textAlign: 'center' }}>
        {t('onboarding.authDesc')}
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 24 }}>
        {/* Token auth card */}
        <div
          style={styles.card(authMethod === 'token')}
          onClick={() => setAuthMethod('token')}
        >
          <h3 style={styles.cardTitle}>
            <Key size={18} color="var(--color-brand-text, var(--accent))" />
            {t('onboarding.tokenMethod')}
          </h3>
          <p style={styles.cardDesc}>
            {t('onboarding.tokenMethodDesc')}
          </p>

          {authMethod === 'token' && (
            <div style={{ marginTop: 16 }}>
              <input
                type="password"
                placeholder={t('onboarding.tokenPlaceholder')}
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  if (tokenError) setTokenError('');
                }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  ...styles.input,
                  ...(tokenError ? styles.inputError : {}),
                }}
              />
              {tokenError && <p style={styles.errorText}>{tokenError}</p>}
              <div style={styles.hint}>
                <span style={{ fontWeight: 600 }}>{t('onboarding.tokenHint')}</span>
                <br />
                {t('onboarding.tokenHintDetail')}
              </div>
            </div>
          )}
        </div>

        {/* OAuth card */}
        <div
          style={styles.card(authMethod === 'oauth')}
          onClick={() => setAuthMethod('oauth')}
        >
          <h3 style={styles.cardTitle}>
            <LogIn size={18} color="var(--color-brand-text, var(--accent))" />
            {t('onboarding.oauthMethod')}
          </h3>
          <p style={styles.cardDesc}>
            {t('onboarding.oauthMethodDesc')}
          </p>

          {authMethod === 'oauth' && (
            <div style={{ marginTop: 16 }}>
              <button
                style={styles.secondaryButton}
                onClick={(e) => {
                  e.stopPropagation();
                  onOAuthStart?.(haUrl);
                }}
              >
                {t('onboarding.openHA')}
                <ExternalLink size={16} />
              </button>
            </div>
          )}
        </div>
      </div>

      {authMethod === 'token' && (
        <button
          style={{
            ...styles.primaryButton,
            ...((!token.trim()) ? styles.primaryButtonDisabled : {}),
          }}
          disabled={!token.trim()}
          onClick={handleComplete}
        >
          {t('onboarding.completeSetup')}
          <Check size={18} />
        </button>
      )}
    </div>
  );

  return (
    <div style={styles.wrapper}>
      <div style={styles.container}>
        {step !== 'addon' && renderStepIndicator()}
        {step === 1 && renderStep1()}
        {step === 2 && renderStep2()}
        {step === 3 && renderStep3()}
        {step === 'addon' && renderAddonStep()}
      </div>
    </div>
  );
}
