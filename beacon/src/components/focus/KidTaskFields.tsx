import { useState } from 'react';
import { useTranslation } from '../../i18n';
import { KID_TASK_EMOJIS } from './kid-model';
import { downscaleKidPhoto, storeKidPhoto } from './kid-photo';
import { useResolvedKidPhotoUrl } from './useResolvedKidPhotoUrl';

interface KidTaskFieldsProps {
  icon: string;
  photo: string;
  dueBy: string;
  onChange: (patch: { icon?: string; photo?: string; dueBy?: string }) => void;
}

/** Emoji, optional photo, and an optional due time for a step or chore. */
export function KidTaskFields({ icon, photo, dueBy, onChange }: KidTaskFieldsProps) {
  const { t } = useTranslation();
  const [error, setError] = useState('');
  const src = useResolvedKidPhotoUrl(photo);

  return (
    <div className="kid-task-fields">
      <div className="kid-task-emojis" role="group" aria-label={t('settings.family.taskIcon')}>
        {KID_TASK_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className={`fm-avatar-option${icon === emoji ? ' fm-avatar-option--selected' : ''}`}
            aria-pressed={icon === emoji}
            onClick={() => onChange({ icon: emoji })}
          >
            {emoji}
          </button>
        ))}
      </div>
      <label className="form-field">
        <span className="form-label">{t('settings.family.taskDue')}</span>
        <input
          type="time"
          className="form-input"
          value={dueBy}
          onChange={(event) => onChange({ dueBy: event.target.value })}
        />
      </label>
      <label className="form-field">
        <span className="form-label">{t('settings.family.taskPhoto')}</span>
        <input
          type="file"
          className="form-input"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            try {
              const dataUrl = await downscaleKidPhoto(file);
              const stored = await storeKidPhoto(dataUrl);
              setError('');
              onChange({ photo: stored });
            } catch {
              setError(t('chores.photoHint'));
            }
          }}
        />
      </label>
      {src ? (
        <span className="kid-task-photo-preview">
          <img src={src} alt="" />
          <button type="button" onClick={() => onChange({ photo: '' })}>
            {t('settings.family.removePhoto')}
          </button>
        </span>
      ) : null}
      {error ? <p className="kid-task-photo-error">{error}</p> : null}
    </div>
  );
}
