import { useTranslation } from '../../i18n';
import { useHideFloatingControls } from '../../hooks/useHideFloatingControls';
import { MEMBER_COLORS } from '../../types/family';
import { FocusBuddy } from './FocusBuddy';
import { BUDDY_LABEL, KID_AVATARS, KID_BUDDIES, type KidBuddyId } from './kid-model';

interface FocusMakeItMineProps {
  color: string;
  avatar: string;
  buddy: KidBuddyId;
  onChange: (patch: { color?: string; avatar?: string; kidBuddy?: KidBuddyId }) => void;
  onClose: () => void;
}

/** No PIN. The parent can hide this sheet. Choices stay inside the approved set. */
export function FocusMakeItMine({ color, avatar, buddy, onChange, onClose }: FocusMakeItMineProps) {
  const { t } = useTranslation();
  useHideFloatingControls();
  return (
    <div className="focus-sheet-backdrop" role="presentation" onClick={onClose}>
      <div
        className="focus-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t('focus.makeItMineTitle')}
        onClick={(event) => event.stopPropagation()}
      >
        <h2>{t('focus.makeItMineTitle')}</h2>
        <p className="focus-sheet-copy">{t('focus.makeItMineShared')}</p>
        <p className="focus-sheet-label">{t('focus.pickColor')}</p>
        <div className="focus-sheet-swatches">
          {MEMBER_COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              className="focus-swatch"
              style={{ backgroundColor: swatch }}
              aria-pressed={swatch === color}
              aria-label={swatch}
              onClick={() => onChange({ color: swatch })}
            />
          ))}
        </div>
        <p className="focus-sheet-label">{t('focus.pickAvatar')}</p>
        <div className="focus-sheet-emojis">
          {KID_AVATARS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="focus-emoji-pick"
              aria-pressed={emoji === avatar}
              onClick={() => onChange({ avatar: emoji })}
            >
              {emoji}
            </button>
          ))}
        </div>
        <p className="focus-sheet-label">{t('focus.pickBuddy')}</p>
        <div className="focus-sheet-emojis">
          {KID_BUDDIES.map((id) => (
            <button
              key={id}
              type="button"
              className="focus-emoji-pick focus-buddy-pick"
              aria-pressed={id === buddy}
              aria-label={t(BUDDY_LABEL[id])}
              onClick={() => onChange({ kidBuddy: id })}
            >
              <FocusBuddy buddy={id} mood="idle" size={64} decorative />
            </button>
          ))}
        </div>
        <button type="button" className="focus-sheet-close" onClick={onClose}>
          {t('focus.makeItMineClose')}
        </button>
      </div>
    </div>
  );
}
