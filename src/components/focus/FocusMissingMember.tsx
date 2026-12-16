import { useRef } from 'react';
import { useTranslation } from '../../i18n';
import { HiddenCornerGesture, type HiddenCornerGestureHandle } from '../HiddenCornerGesture';
import { type KioskHotCorner } from '../../display/hidden-gesture';

interface FocusMissingMemberProps {
  members: readonly { hasPin?: boolean; pin?: string | null }[];
  corner: KioskHotCorner;
  onExit: () => void;
}

/**
 * `?display=` named a member that is not in the family. The parent shell
 * stays unmounted. Leaving uses the same PIN or confirm path as Kid Display.
 */
export function FocusMissingMember({ members, corner, onExit }: FocusMissingMemberProps) {
  const { t } = useTranslation();
  const gestureRef = useRef<HiddenCornerGestureHandle>(null);
  return (
    <div className="focus-invalid-lock">
      <p>{t('app.kidDisplayNotFound')}</p>
      <button type="button" className="settings-btn" onClick={() => gestureRef.current?.request()}>
        {t('app.dismiss')}
      </button>
      <HiddenCornerGesture
        ref={gestureRef}
        purpose="kid-display"
        corner={corner}
        members={members}
        onGrantedChange={(granted) => {
          if (granted) onExit();
        }}
      />
    </div>
  );
}
