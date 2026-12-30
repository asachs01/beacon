import { OPEN_METEO_HOME_URL } from '../on-device/open-meteo';
import { openExternalUrl } from '../native/open-external';
import { useTranslation } from '../i18n';

interface OpenMeteoCreditProps {
  className?: string;
}

/**
 * Required Open-Meteo attribution. The link opens in the system browser on
 * native (Capacitor external navigation) and a new tab on web.
 */
export function OpenMeteoCredit({ className }: OpenMeteoCreditProps) {
  const { t } = useTranslation();
  return (
    <a
      className={className ?? 'open-meteo-credit'}
      href={OPEN_METEO_HOME_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        openExternalUrl(OPEN_METEO_HOME_URL);
      }}
    >
      {t('settings.onDevice.weatherCredit')}
    </a>
  );
}
