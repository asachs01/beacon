import { useEffect, type CSSProperties } from 'react';
import type { KidCelebrationIntensity } from './kid-model';
import { prefersReducedMotion } from './kid-model';

interface FocusCelebrationProps {
  title: string;
  avatar: string;
  intensity: KidCelebrationIntensity;
  onDismiss: () => void;
}

const BURST = ['⭐', '🎉', '✨', '🌟', '💛', '🎈'];

/** Full-screen cheer. Auto-dismisses. A tap dismisses sooner. */
export function FocusCelebration({ title, avatar, intensity, onDismiss }: FocusCelebrationProps) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 3000);
    return () => window.clearTimeout(timer);
  }, [onDismiss]);

  const count = intensity === 'calm' || prefersReducedMotion() ? 0 : intensity === 'party' ? 16 : 8;

  return (
    <button type="button" className={`focus-party focus-party--${intensity}`} onClick={onDismiss}>
      <span className="focus-party-avatar" aria-hidden="true">{avatar}</span>
      <span className="focus-party-title">{title}</span>
      {count > 0 ? (
        <span className="focus-confetti" aria-hidden="true">
          {Array.from({ length: count }, (_, index) => (
            <span key={index} style={{ '--i': index } as CSSProperties}>
              {BURST[index % BURST.length]}
            </span>
          ))}
        </span>
      ) : null}
    </button>
  );
}
