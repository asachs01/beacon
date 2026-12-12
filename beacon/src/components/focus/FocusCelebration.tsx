import { useEffect, type CSSProperties } from 'react';
import { useTranslation } from '../../i18n';
import { FocusBuddy } from './FocusBuddy';
import { FocusBeacon } from './FocusScene';
import { KidLighthouse3D } from './KidLighthouse3D';
import type { BuddyMood } from './buddy-mood';
import { prefersReducedMotion, type KidBuddyId, type KidCelebrationIntensity } from './kid-model';

interface FocusCelebrationProps {
  title: string;
  avatar: string;
  color: string;
  buddy: KidBuddyId;
  stars: number;
  intensity: KidCelebrationIntensity;
  onDismiss: () => void;
}

/** A short Beacon cheer. Gold is the beam, not a full-screen fill. */
export function FocusCelebration({
  title,
  avatar,
  color,
  buddy,
  stars,
  intensity,
  onDismiss,
}: FocusCelebrationProps) {
  const { t } = useTranslation();
  const reduced = prefersReducedMotion();
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 4500);
    return () => window.clearTimeout(timer);
  }, [onDismiss]);

  const count = intensity === 'calm' || reduced ? 0 : intensity === 'party' ? 28 : 16;
  const mood: BuddyMood = reduced ? 'idle' : 'cheer';

  return (
    <button
      type="button"
      className={[
        'focus-party',
        `focus-party--${intensity}`,
        reduced ? 'focus-party--still' : '',
      ].filter(Boolean).join(' ')}
      onClick={onDismiss}
    >
      {count > 0 ? (
        <span className="focus-confetti" aria-hidden="true">
          {Array.from({ length: count }, (_, index) => (
            <span
              key={index}
              className={index % 2 === 0 ? 'focus-bit focus-bit--brand' : 'focus-bit'}
              style={{
                '--i': index,
                top: `${6 + ((index * 17) % 78)}%`,
                left: `${(index * 13) % 92}%`,
              } as CSSProperties}
            />
          ))}
        </span>
      ) : null}
      <span className="focus-party-stack">
        {intensity === 'calm' ? (
          <FocusBeacon glow={1} />
        ) : (
          <KidLighthouse3D progress={1} variant="celebration" />
        )}
        <FocusBuddy buddy={buddy} mood={mood} size={96} decorative />
        <span className="focus-party-avatar" style={{ boxShadow: `0 0 0 3px ${color}` }} aria-hidden="true">{avatar}</span>
        <span className="focus-party-title">{title}</span>
        <span className="focus-party-stars">{t('focus.starsEarned', { count: String(stars) })}</span>
      </span>
    </button>
  );
}
