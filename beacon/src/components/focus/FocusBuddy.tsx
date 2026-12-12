import { useTranslation } from '../../i18n';
import type { KidBuddyId } from './kid-model';

export type BuddyMood = 'wave' | 'cheer' | 'idle' | 'sleep';

interface FocusBuddyProps {
  buddy: KidBuddyId;
  mood: BuddyMood;
}

const LABELS = {
  pip: 'focus.buddyPip',
  luma: 'focus.buddyLuma',
  moss: 'focus.buddyMoss',
  nori: 'focus.buddyNori',
} as const;

/** A small creature that only waves, cheers, rests, or sleeps. */
export function FocusBuddy({ buddy, mood }: FocusBuddyProps) {
  const { t } = useTranslation();
  const eyesOpen = mood !== 'sleep';
  return (
    <span className={`focus-buddy focus-buddy--${buddy} focus-buddy--${mood}`} role="img" aria-label={t(LABELS[buddy])}>
      <svg viewBox="0 0 80 80" width="72" height="72" aria-hidden="true">
        {buddy === 'luma' && <polygon points="40,6 48,30 74,32 54,48 60,74 40,60 20,74 26,48 6,32 32,30" />}
        {buddy === 'moss' && <ellipse cx="40" cy="46" rx="26" ry="22" />}
        {buddy === 'nori' && (
          <>
            <circle cx="40" cy="44" r="22" />
            <polygon points="22,28 14,10 32,24" />
            <polygon points="58,28 66,10 48,24" />
          </>
        )}
        {buddy === 'pip' && <circle cx="40" cy="42" r="24" />}
        {eyesOpen ? (
          <>
            <circle className="focus-buddy-eye" cx="32" cy="40" r="3" />
            <circle className="focus-buddy-eye" cx="48" cy="40" r="3" />
          </>
        ) : (
          <>
            <path className="focus-buddy-eye" d="M28 40 H36" />
            <path className="focus-buddy-eye" d="M44 40 H52" />
          </>
        )}
        <path className="focus-buddy-smile" d="M32 52 Q40 58 48 52" />
      </svg>
    </span>
  );
}
