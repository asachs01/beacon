import { useEffect, useId, useRef, useState } from 'react';
import { SETTINGS_SAVE_DELAY_MS } from '../hooks/useSettings';
import { useTranslation } from '../i18n';

interface FamilyNameFieldProps {
  value: string;
  onChange: (value: string) => void;
}

/**
 * Family Name auto-saves with the rest of Settings. Show a brief "Saved"
 * after the debounce settles (or on blur) so the change does not feel silent.
 */
export function FamilyNameField({ value, onChange }: FamilyNameFieldProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const statusId = useId();
  const [showSaved, setShowSaved] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (hideTimer.current) clearTimeout(hideTimer.current);
  }, []);

  const markSaved = () => {
    dirty.current = false;
    setShowSaved(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setShowSaved(false), 2000);
  };

  const handleChange = (next: string) => {
    onChange(next);
    dirty.current = true;
    setShowSaved(false);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(markSaved, SETTINGS_SAVE_DELAY_MS);
  };

  const handleBlur = () => {
    if (!dirty.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    markSaved();
  };

  return (
    <div className="settings-row">
      <div>
        <label className="settings-row-label" htmlFor={inputId}>
          {t('settings.general.familyNameLabel')}
        </label>
        <div className="settings-row-sublabel">{t('settings.general.familyNameSublabel')}</div>
      </div>
      <div className="settings-row-value settings-family-name-control">
        <input
          id={inputId}
          type="text"
          className="settings-input"
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          onBlur={handleBlur}
          aria-describedby={showSaved ? statusId : undefined}
        />
        {showSaved && (
          <span id={statusId} className="settings-saved-indicator" role="status">
            {t('settings.general.familyNameSaved')}
          </span>
        )}
      </div>
    </div>
  );
}
