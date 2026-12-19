import { useEffect, type ReactNode } from 'react';
import { useTranslation } from '../../i18n';

interface FocusSettingsOverlayProps {
  onClose: () => void;
  children: ReactNode;
}

/** Full-screen Settings while Kid Display stays assigned underneath. */
export function FocusSettingsOverlay({ onClose, children }: FocusSettingsOverlayProps) {
  const { t } = useTranslation();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return;
      if (event.target instanceof HTMLInputElement
        || event.target instanceof HTMLTextAreaElement
        || event.target instanceof HTMLSelectElement) {
        return;
      }
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="focus-settings-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('settings.title')}
    >
      <div className="focus-settings-bar">
        <button type="button" className="settings-btn settings-btn--primary" onClick={onClose}>
          {t('focus.backToKidDisplay')}
        </button>
      </div>
      <div className="focus-settings-body">
        {children}
      </div>
    </div>
  );
}
