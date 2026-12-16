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
 * A Beacon companion: surface-colored body, warm-white face, gold eyes, member-color accent.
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

function Eyes({ y, r = 5, spread = 18 }: { y: number; r?: number; spread?: number }) {
  const left = 60 - spread / 2;
  const right = 60 + spread / 2;
  return (
    <>
      <g className="buddy-eye-open">
        <circle className="buddy-gold" cx={left} cy={y} r={r} />
        <circle className="buddy-gold" cx={right} cy={y} r={r} />
        <circle className="buddy-ink-fill" cx={left} cy={y} r={r * 0.38} />
        <circle className="buddy-ink-fill" cx={right} cy={y} r={r * 0.38} />
      </g>
      <g className="buddy-eye-shut">
        <path d={`M${left - 6} ${y} H${left + 6}`} />
        <path d={`M${right - 6} ${y} H${right + 6}`} />
      </g>
    </>
  );
}

function Arms({ y = 78 }: { y?: number }) {
  return (
    <>
      <rect className="buddy-body buddy-arm" x="14" y={y} width="20" height="8" rx="4" />
      <rect className="buddy-body buddy-arm" x="86" y={y} width="20" height="8" rx="4" />
      <g className="buddy-cheer-arms">
        <rect className="buddy-body" x="18" y="36" width="20" height="8" rx="4" transform="rotate(-48 28 40)" />
        <rect className="buddy-body" x="82" y="36" width="20" height="8" rx="4" transform="rotate(48 92 40)" />
      </g>
    </>
  );
}

function Beam() {
  return (
    <>
      <Arms y={88} />
      <path className="buddy-glow buddy-glow-3" d="M18 42 A42 42 0 0 1 102 42" />
      <path className="buddy-glow buddy-glow-2" d="M30 42 A30 30 0 0 1 90 42" />
      <path className="buddy-glow buddy-glow-1" d="M42 42 A18 18 0 0 1 78 42" />
      <rect className="buddy-body" x="34" y="36" width="52" height="34" rx="10" />
      <rect className="buddy-face" x="40" y="42" width="40" height="22" rx="8" />
      <Eyes y={50} r={6.2} spread={20} />
      <path className="buddy-eye-open buddy-smile" d="M46 60 Q60 70 74 60" />
      <path className="buddy-body" d="M50 70 L44 96 H76 L70 70 Z" />
      <path className="buddy-accent" d="M36 96 H84 L88 110 H32 Z" />
    </>
  );
}

function Owl() {
  return (
    <>
      <Arms />
      <path className="buddy-accent" d="M36 30 L46 48 H26 Z" />
      <path className="buddy-accent" d="M84 30 L94 48 H74 Z" />
      <path className="buddy-body" d="M40 26 L50 44 H30 Z" />
      <path className="buddy-body" d="M80 26 L90 44 H70 Z" />
      <circle className="buddy-body" cx="60" cy="80" r="26" />
      <circle className="buddy-body" cx="60" cy="48" r="24" />
      <ellipse className="buddy-face" cx="60" cy="50" rx="14" ry="12" />
      <Eyes y={48} r={5} spread={16} />
      <path className="buddy-accent" d="M54 56 H66 L60 66 Z" />
    </>
  );
}

function Fox() {
  return (
    <>
      <Arms />
      <path className="buddy-accent" d="M30 38 L16 12 L46 30 Z" />
      <path className="buddy-accent" d="M90 38 L104 12 L74 30 Z" />
      <path className="buddy-body" d="M34 42 L24 18 L50 34 Z" />
      <path className="buddy-body" d="M86 42 L96 18 L70 34 Z" />
      <circle className="buddy-body" cx="60" cy="84" r="24" />
      <circle className="buddy-body" cx="60" cy="50" r="24" />
      <ellipse className="buddy-face" cx="60" cy="52" rx="14" ry="12" />
      <Eyes y={50} r={5} spread={16} />
      <path className="buddy-accent" d="M60 54 L52 66 H68 Z" />
    </>
  );
}

function Star() {
  return (
    <>
      <Arms y={96} />
      <path
        className="buddy-body"
        d="M60 8 L72 40 H106 L78 60 L90 96 L60 76 L30 96 L42 60 L14 40 H48 Z"
      />
      <circle className="buddy-face" cx="60" cy="52" r="16" />
      <circle className="buddy-accent" cx="60" cy="64" r="6" />
      <Eyes y={50} r={4.2} spread={14} />
    </>
  );
}
