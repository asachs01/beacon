import { useEffect, useRef, useState } from 'react';
import {
  BACKGROUND_BLUR_MAX,
  BACKGROUND_STRENGTH_MAX,
  BACKGROUND_STRENGTH_MIN,
  backgroundImageUrl,
  deleteBackgroundImage,
  downscaleBackgroundImage,
  resolveBackgroundImageUrl,
  uploadBackgroundImage,
  type BackgroundImageSettings as BackgroundImageValues,
  type BackgroundSlot,
} from '../display/background-image';
import { isOnDeviceMode } from '../on-device/mode';
import { useTranslation, type TranslationKey } from '../i18n';

type UploadError = 'type' | 'size' | 'upload';

const ERROR_KEYS: Record<UploadError, TranslationKey> = {
  type: 'settings.appearance.backgroundErrorType',
  size: 'settings.appearance.backgroundErrorSize',
  upload: 'settings.appearance.backgroundErrorUpload',
};

const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const SLOT_COPY: Record<BackgroundSlot, { label: TranslationKey; hint: TranslationKey; alt: TranslationKey }> = {
  landscape: {
    label: 'settings.appearance.backgroundLandscapeLabel',
    hint: 'settings.appearance.backgroundLandscapeHint',
    alt: 'settings.appearance.backgroundPreviewAltLandscape',
  },
  portrait: {
    label: 'settings.appearance.backgroundPortraitLabel',
    hint: 'settings.appearance.backgroundPortraitHint',
    alt: 'settings.appearance.backgroundPreviewAltPortrait',
  },
};

const SLOT_SETTING: Record<BackgroundSlot, 'backgroundImage' | 'backgroundImagePortrait'> = {
  landscape: 'backgroundImage',
  portrait: 'backgroundImagePortrait',
};

interface BackgroundImageSettingsProps extends BackgroundImageValues {
  onUpdate: (patch: Partial<BackgroundImageValues>) => void;
}

/** Settings → Appearance → Background image. */
export function BackgroundImageSettings({
  backgroundImage,
  backgroundImagePortrait,
  backgroundImageStrength,
  backgroundImageBlur,
  onUpdate,
}: BackgroundImageSettingsProps) {
  const { t } = useTranslation();
  const anyImage = Boolean(backgroundImage || backgroundImagePortrait);

  return (
    <div className="settings-group" id="settings-background">
      <div className="settings-group-title">{t('settings.appearance.backgroundTitle')}</div>
      <p className="settings-font-intro">{t('settings.appearance.backgroundDesc')}</p>

      <div className="settings-background-slots">
        <BackgroundSlotPicker slot="landscape" imageId={backgroundImage} onUpdate={onUpdate} />
        <BackgroundSlotPicker slot="portrait" imageId={backgroundImagePortrait} onUpdate={onUpdate} />
      </div>

      {anyImage && (
        <>
          <div className="settings-row">
            <div>
              <div className="settings-row-label">{t('settings.appearance.backgroundStrengthLabel')}</div>
              <div className="settings-row-sublabel">{t('settings.appearance.backgroundStrengthSublabel')}</div>
            </div>
            <div className="settings-slider-wrapper">
              <input
                type="range"
                className="settings-slider"
                aria-label={t('settings.appearance.backgroundStrengthLabel')}
                value={backgroundImageStrength}
                min={BACKGROUND_STRENGTH_MIN}
                max={BACKGROUND_STRENGTH_MAX}
                step={5}
                onChange={(e) => onUpdate({ backgroundImageStrength: Number(e.target.value) })}
              />
              <span className="settings-slider-value">{backgroundImageStrength}%</span>
            </div>
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row-label">{t('settings.appearance.backgroundBlurLabel')}</div>
              <div className="settings-row-sublabel">{t('settings.appearance.backgroundBlurSublabel')}</div>
            </div>
            <div className="settings-slider-wrapper">
              <input
                type="range"
                className="settings-slider"
                aria-label={t('settings.appearance.backgroundBlurLabel')}
                value={backgroundImageBlur}
                min={0}
                max={BACKGROUND_BLUR_MAX}
                step={2}
                onChange={(e) => onUpdate({ backgroundImageBlur: Number(e.target.value) })}
              />
              <span className="settings-slider-value">{backgroundImageBlur}px</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

interface BackgroundSlotPickerProps {
  slot: BackgroundSlot;
  imageId: string;
  onUpdate: (patch: Partial<BackgroundImageValues>) => void;
}

/** Choose, replace or remove the picture for one orientation. */
function BackgroundSlotPicker({ slot, imageId, onUpdate }: BackgroundSlotPickerProps) {
  const { t } = useTranslation();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UploadError | null>(null);
  const [previewUrl, setPreviewUrl] = useState(() => (
    isOnDeviceMode() ? '' : backgroundImageUrl(imageId)
  ));
  const copy = SLOT_COPY[slot];
  const key = SLOT_SETTING[slot];

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!imageId) {
        if (!cancelled) setPreviewUrl('');
        return;
      }
      const url = isOnDeviceMode()
        ? await resolveBackgroundImageUrl(imageId)
        : backgroundImageUrl(imageId);
      if (!cancelled) setPreviewUrl(url.startsWith('on-device://') ? '' : url);
    })();
    return () => {
      cancelled = true;
    };
  }, [imageId]);

  const handleFile = async (file: File) => {
    setError(null);
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('type');
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await downscaleBackgroundImage(file);
      const id = await uploadBackgroundImage(dataUrl, slot);
      onUpdate({ [key]: id });
    } catch (err) {
      setError(err instanceof Error && err.message === 'size' ? 'size' : 'upload');
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    setError(null);
    onUpdate({ [key]: '' });
    void deleteBackgroundImage(imageId);
  };

  return (
    <div className={`settings-background-picker settings-background-picker--${slot}`}>
      <div className="settings-row-label">{t(copy.label)}</div>
      <p className="settings-font-note">{t(copy.hint)}</p>
      {previewUrl && <img className="settings-background-preview" src={previewUrl} alt={t(copy.alt)} />}
      <div className="settings-font-actions">
        <button
          type="button"
          className="settings-btn"
          disabled={busy}
          aria-label={`${t(copy.label)}: ${previewUrl ? t('settings.appearance.backgroundReplace') : t('settings.appearance.backgroundChoose')}`}
          onClick={() => fileRef.current?.click()}
        >
          {busy
            ? t('settings.appearance.backgroundUploading')
            : previewUrl
              ? t('settings.appearance.backgroundReplace')
              : t('settings.appearance.backgroundChoose')}
        </button>
        {previewUrl && (
          <button
            type="button"
            className="settings-btn"
            disabled={busy}
            aria-label={`${t(copy.label)}: ${t('settings.appearance.backgroundRemove')}`}
            onClick={remove}
          >
            {t('settings.appearance.backgroundRemove')}
          </button>
        )}
      </div>
      {error && <p className="settings-font-error" role="alert">{t(ERROR_KEYS[error])}</p>}
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPTED_TYPES.join(',')}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        data-testid={`background-image-input-${slot}`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleFile(file);
        }}
      />
    </div>
  );
}
