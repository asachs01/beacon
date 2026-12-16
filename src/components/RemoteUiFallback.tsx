import { getAddonBaseUrl } from '../api/addon-connection';
import { useTranslation } from '../i18n';
import type { ProbeFailure } from '../native/remote-ui';

export function RemoteUiConnecting() {
  const { t } = useTranslation();
  return (
    <div className="pair-device">
      <div className="pair-device-card">
        <h1 className="pair-device-title">{t('remoteUi.connecting')}</h1>
      </div>
    </div>
  );
}

export function RemoteUiFallback({
  reason,
  onRetry,
  onUseBundled,
  onServerSettings,
}: {
  reason: ProbeFailure | null;
  onRetry: () => void;
  onUseBundled: () => void;
  onServerSettings?: () => void;
}) {
  const { t } = useTranslation();
  const url = getAddonBaseUrl() ?? '';
  const unreachable = reason === 'timeout' || reason === 'unreachable' || reason == null;
  const title = unreachable
    ? t('remoteUi.unreachableTitle')
    : t('remoteUi.incompatibleTitle');
  const body = unreachable
    ? t('remoteUi.unreachableBody', { url })
    : reason === 'too-new'
      ? t('remoteUi.tooNewBody')
      : reason === 'too-old'
        ? t('remoteUi.tooOldBody')
        : t('remoteUi.incompatibleBody');

  return (
    <div className="pair-device">
      <div className="pair-device-card">
        <h1 className="pair-device-title">{title}</h1>
        <p className="pair-device-subtitle" role="alert">{body}</p>
        <button type="button" className="settings-btn pair-device-submit" onClick={onRetry}>
          {t('remoteUi.retry')}
        </button>
        <button type="button" className="settings-btn" onClick={onUseBundled}>
          {t('remoteUi.useBundled')}
        </button>
        {onServerSettings && (
          <button type="button" className="settings-btn" onClick={onServerSettings}>
            {t('remoteUi.serverSettings')}
          </button>
        )}
      </div>
    </div>
  );
}
