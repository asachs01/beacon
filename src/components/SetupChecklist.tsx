import { Check } from 'lucide-react';
import { useTranslation, type TranslationKey } from '../i18n';
import {
  setupChecklistItemsForMode,
  type SetupChecklistItemId,
  type SetupChecklistProgress,
} from '../display/setup-checklist';
import type { SettingsSection } from './SettingsView';

const ITEM_LABELS: Record<SetupChecklistItemId, TranslationKey> = {
  family: 'setupChecklist.family',
  calendars: 'setupChecklist.calendars',
  weather: 'setupChecklist.weather',
  pin: 'setupChecklist.pin',
};

interface SetupChecklistProps {
  progress: SetupChecklistProgress;
  onOpenSection: (section: SettingsSection) => void;
  onSkip: () => void;
  /** Hide HA-only steps in on-device standalone mode. */
  onDeviceMode?: boolean;
}

/**
 * Skippable first-run checklist after pairing a fresh install.
 * Opens Settings at the matching section for each step.
 */
export function SetupChecklist({
  progress,
  onOpenSection,
  onSkip,
  onDeviceMode = false,
}: SetupChecklistProps) {
  const { t } = useTranslation();
  const items = setupChecklistItemsForMode(onDeviceMode);

  return (
    <div className="setup-checklist-overlay" role="dialog" aria-modal="true" aria-labelledby="setup-checklist-title">
      <div className="setup-checklist-card">
        <h2 id="setup-checklist-title" className="setup-checklist-title">
          {t('setupChecklist.title')}
        </h2>
        <p className="setup-checklist-subtitle">{t('setupChecklist.subtitle')}</p>
        <ul className="setup-checklist-list">
          {items.map((item) => {
            const done = progress[item.id];
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`setup-checklist-item${done ? ' setup-checklist-item--done' : ''}`}
                  onClick={() => onOpenSection(item.section)}
                >
                  <span className="setup-checklist-item-status" aria-hidden="true">
                    {done ? <Check size={16} strokeWidth={2.5} /> : null}
                  </span>
                  <span className="setup-checklist-item-label">{t(ITEM_LABELS[item.id])}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="setup-checklist-actions">
          <button type="button" className="settings-btn setup-checklist-skip" onClick={onSkip}>
            {t('setupChecklist.skip')}
          </button>
        </div>
      </div>
    </div>
  );
}
