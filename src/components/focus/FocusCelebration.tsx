import { useEffect, type CSSProperties } from 'react';
import { useTranslation } from '../../i18n';
import { FocusBuddy } from './FocusBuddy';
import type { BuddyMood } from './buddy-mood';
import { inkOn, prefersReducedMotion, type KidBuddyId, type KidCelebrationIntensity } from './kid-model';

interface FocusCelebrationProps {
  title: string;
  avatar: string;
  color: string;
  buddy: KidBuddyId;
  stars: number;
  intensity: KidCelebrationIntensity;
  onDismiss: () => void;
}

const BURST = ['⭐', '🎉', '✨', '🌟', '🎈', '💛', '🎊', '🟣', '💚', '🧡'];

function mixHex(hex: string, toward: string, amount: number): string {
  const parse = (value: string) => {
    const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    if (!match) return [34, 197, 94];
    const n = parseInt(match[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const from = parse(hex);
  const to = parse(toward);
  const mixed = from.map((channel, index) => Math.round(channel + (to[index] - channel) * amount));
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/** Full-screen cheer in the child's color. Auto-dismisses. A tap dismisses sooner. */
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
    const timer = window.setTimeout(onDismiss, 3000);
    return () => window.clearTimeout(timer);
  }, [onDismiss]);

  const ink = inkOn(color);
  const deep = ink === '#ffffff' ? mixHex(color, '#070b16', 0.42) : mixHex(color, '#fffaf2', 0.2);
  const count = intensity === 'calm' || reduced ? 0 : intensity === 'party' ? 42 : 26;
  const mood: BuddyMood = reduced ? 'idle' : 'cheer';

  return (
    <button
      type="button"
      className={[
        'focus-party',
        `focus-party--${intensity}`,
        reduced ? 'focus-party--still' : '',
      ].filter(Boolean).join(' ')}
      style={{
        background: `linear-gradient(165deg, ${color} 0%, ${deep} 100%)`,
        color: ink,
      }}
      onClick={onDismiss}
    >
      {count > 0 ? (
        <span className="focus-confetti" aria-hidden="true">
          {Array.from({ length: count }, (_, index) => (
            <span key={index} style={{ '--i': index } as CSSProperties}>
              {BURST[index % BURST.length]}
            </span>
          ))}
        </span>
      ) : null}
      <span className="focus-party-stack">
        <FocusBuddy buddy={buddy} mood={mood} size={140} decorative />
        <span className="focus-party-avatar" aria-hidden="true">{avatar}</span>
        <span className="focus-party-title">{title}</span>
        {stars > 0 ? (
          <span className="focus-party-stars">{t('focus.starsEarned', { count: String(stars) })}</span>
        ) : null}
      </span>
    </button>
  );
}
