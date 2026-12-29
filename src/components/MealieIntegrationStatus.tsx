import { useEffect, useState } from 'react';
import { coerceMealieStatus, mealieStatusUrl, type MealieStatus } from '../api/mealie';
import { useTranslation } from '../i18n';

function formatSync(iso: string, locale: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/**
 * Connected / last sync / error only. There is no URL or token field:
 * those live in the add-on options or MEALIE_URL / MEALIE_TOKEN.
 */
export function MealieIntegrationStatus({
  skipDuplicates = false,
  onSkipDuplicatesChange,
}: {
  skipDuplicates?: boolean;
  onSkipDuplicatesChange?: (value: boolean) => void;
} = {}) {
  const { t, lang } = useTranslation();
  const locale = lang === 'en' ? 'en-US' : lang;
  const [status, setStatus] = useState<MealieStatus | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(mealieStatusUrl(), { cache: 'no-store', signal: controller.signal });
        if (!res.ok || cancelled) return;
        const next = coerceMealieStatus(await res.json());
        if (!cancelled) setStatus(next);
      } catch {
        /* leave the not-configured copy in place */
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const connected = status?.ok === true;
  const when = status?.lastSyncAt ? formatSync(status.lastSyncAt, locale) : null;

  return (
    <div className="settings-group">
      <div className="settings-group-title">{t('settings.integrations.mealieTitle')}</div>
      <div className="settings-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            className={`settings-status-dot ${connected ? 'settings-status-dot--connected' : 'settings-status-dot--disconnected'}`}
          />
          <div>
            <div className="settings-row-label">{t('settings.integrations.connectionStatusLabel')}</div>
            <div className="settings-row-sublabel settings-status-lines">
              {!status?.configured && t('settings.integrations.mealieNotConfigured')}
              {status?.configured && connected && (
                <>
                  <span>{t('settings.integrations.connected')}</span>
                  <span>
                    {when
                      ? t('settings.integrations.mealieLastSync', { when })
                      : t('settings.integrations.mealieWaiting')}
                  </span>
                </>
              )}
              {status?.configured && !connected && (
                <>
                  <span>{t('meals.mealieUnavailable')}</span>
                  {status.error ? <span>{status.error}</span> : null}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-row-sublabel">{t('settings.integrations.mealieReadOnly')}</div>
      </div>
      {onSkipDuplicatesChange && (
        <div className="settings-row">
          <div>
            <div className="settings-row-label">{t('settings.integrations.mealieSkipDuplicatesLabel')}</div>
            <div className="settings-row-sublabel">{t('settings.integrations.mealieSkipDuplicatesSublabel')}</div>
          </div>
          <label className="settings-toggle">
            <input
              type="checkbox"
              checked={skipDuplicates}
              aria-label={t('settings.integrations.mealieSkipDuplicatesLabel')}
              onChange={(event) => onSkipDuplicatesChange(event.target.checked)}
            />
            <span className="settings-toggle-track" />
            <span className="settings-toggle-thumb" />
          </label>
        </div>
      )}
    </div>
  );
}
