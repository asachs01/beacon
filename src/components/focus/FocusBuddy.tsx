import { useTranslation } from '../../i18n';
import { BUDDY_LABEL, type KidBuddyId } from './kid-model';
import type { BuddyMood } from './buddy-mood';

export type { BuddyMood } from './buddy-mood';

interface FocusBuddyProps {
  buddy: KidBuddyId;
  mood: BuddyMood;
  size?: number;
  /** Path marker and picker thumb. The header buddy keeps the name. */
  decorative?: boolean;
}

/**
 * A Beacon companion in the same geometric language as the mark.
 * Poses swap with opacity. Cheer is a short transform.
 */
export function FocusBuddy({ buddy, mood, size = 96, decorative = false }: FocusBuddyProps) {
  const { t } = useTranslation();
  const pose = mood === 'wave' ? 'idle' : mood;
  return (
    <span
      className={`focus-buddy focus-buddy--${buddy} focus-buddy--${pose}`}
      style={{ width: size, height: size }}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : t(BUDDY_LABEL[buddy])}
    >
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
        <g className="buddy-bob">
          {buddy === 'beam' && <Beam />}
          {buddy === 'owl' && <Owl />}
          {buddy === 'fox' && <Fox />}
          {buddy === 'star' && <Star />}
        </g>
      </svg>
    </span>
  );
}

function Eyes({ y, r = 3.2, spread = 20 }: { y: number; r?: number; spread?: number }) {
  const left = 60 - spread / 2;
  const right = 60 + spread / 2;
  return (
    <>
      <g className="buddy-eye-open">
        <circle className="buddy-cut" cx={left} cy={y} r={r} />
        <circle className="buddy-cut" cx={right} cy={y} r={r} />
      </g>
      <g className="buddy-eye-shut">
        <path d={`M${left - 5} ${y} H${left + 5}`} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <path d={`M${right - 5} ${y} H${right + 5}`} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </g>
    </>
  );
}

function Arms({ y = 78 }: { y?: number }) {
  return (
    <>
      <rect className="buddy-arm" x="16" y={y} width="18" height="6" rx="3" fill="currentColor" />
      <rect className="buddy-arm" x="86" y={y} width="18" height="6" rx="3" fill="currentColor" />
      <g className="buddy-cheer-arms">
        <rect x="22" y="40" width="18" height="6" rx="3" fill="currentColor" transform="rotate(-46 31 43)" />
        <rect x="80" y="40" width="18" height="6" rx="3" fill="currentColor" transform="rotate(46 89 43)" />
      </g>
    </>
  );
}

function Beam() {
  return (
    <>
      <Arms y={90} />
      <path className="focus-glow focus-glow-3" d="M22 40 A38 38 0 0 1 98 40" />
      <path className="focus-glow focus-glow-2" d="M34 40 A26 26 0 0 1 86 40" />
      <path className="focus-glow focus-glow-1" d="M44 40 A16 16 0 0 1 76 40" />
      <rect x="38" y="36" width="44" height="32" rx="8" fill="currentColor" />
      <Eyes y={48} r={4.5} spread={18} />
      <path className="buddy-eye-open buddy-smile" d="M48 58 Q60 66 72 58" />
      <path d="M52 68 L46 90 H74 L68 68 Z" fill="currentColor" />
      <path d="M34 90 H86 L90 108 H30 Z" fill="currentColor" />
    </>
  );
}

function Owl() {
  return (
    <>
      <Arms />
      <path d="M38 28 L48 44 H28 Z" fill="currentColor" />
      <path d="M82 28 L92 44 H72 Z" fill="currentColor" />
      <circle cx="60" cy="78" r="26" fill="currentColor" />
      <circle cx="60" cy="46" r="22" fill="currentColor" />
      <Eyes y={46} />
      <path className="buddy-cut" d="M56 56 H64 L60 62 Z" />
    </>
  );
}

function Fox() {
  return (
    <>
      <Arms />
      <path d="M34 40 L22 16 L48 32 Z" fill="currentColor" />
      <path d="M86 40 L98 16 L72 32 Z" fill="currentColor" />
      <circle cx="60" cy="82" r="24" fill="currentColor" />
      <circle cx="60" cy="48" r="22" fill="currentColor" />
      <path className="buddy-cut" d="M60 54 L54 62 H66 Z" />
      <Eyes y={46} />
    </>
  );
}

function Star() {
  return (
    <>
      <Arms y={92} />
      <path
        d="M60 14 L70 42 H100 L76 58 L84 88 L60 72 L36 88 L44 58 L20 42 H50 Z"
        fill="currentColor"
      />
      <Eyes y={50} />
    </>
  );
}
