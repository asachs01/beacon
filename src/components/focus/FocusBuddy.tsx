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
 * A small friend that only waves, cheers, rests, or sleeps.
 * Poses swap with opacity. The bob, wave, and cheer are transforms.
 */
export function FocusBuddy({ buddy, mood, size = 112, decorative = false }: FocusBuddyProps) {
  const { t } = useTranslation();
  return (
    <span
      className={`focus-buddy focus-buddy--${buddy} focus-buddy--${mood}`}
      style={{ width: size, height: size }}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : t(BUDDY_LABEL[buddy])}
    >
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
        <g className="buddy-bob">
          {buddy === 'fox' && <Fox />}
          {buddy === 'owl' && <Owl />}
          {buddy === 'dino' && <Dino />}
          {buddy === 'blob' && <Blob />}
        </g>
      </svg>
    </span>
  );
}

function Eyes({ y = 36 }: { y?: number }) {
  return (
    <>
      <g className="buddy-eye-open">
        <circle cx="48" cy={y} r="4.5" fill="#1d2433" />
        <circle cx="72" cy={y} r="4.5" fill="#1d2433" />
        <circle cx="49.5" cy={y - 1.4} r="1.5" fill="#fff" />
        <circle cx="73.5" cy={y - 1.4} r="1.5" fill="#fff" />
      </g>
      <g className="buddy-eye-shut">
        <path d={`M43 ${y} Q48 ${y - 4} 53 ${y}`} fill="none" stroke="#1d2433" strokeWidth="2.6" strokeLinecap="round" />
        <path d={`M67 ${y} Q72 ${y - 4} 77 ${y}`} fill="none" stroke="#1d2433" strokeWidth="2.6" strokeLinecap="round" />
      </g>
    </>
  );
}

function Feet({ fill }: { fill: string }) {
  return (
    <>
      <ellipse cx="46" cy="108" rx="12" ry="7" fill={fill} />
      <ellipse cx="74" cy="108" rx="12" ry="7" fill={fill} />
    </>
  );
}

function Fox() {
  return (
    <>
      <Feet fill="#e36a22" />
      <ellipse cx="60" cy="78" rx="26" ry="22" fill="#f28c28" />
      <ellipse cx="60" cy="86" rx="14" ry="12" fill="#fff4e8" />
      <ellipse className="buddy-arm" cx="30" cy="80" rx="8" ry="5" fill="#e36a22" />
      <ellipse cx="90" cy="80" rx="8" ry="5" fill="#e36a22" />
      <g className="buddy-cheer-arms">
        <ellipse cx="32" cy="48" rx="8" ry="5" fill="#e36a22" transform="rotate(-40 32 48)" />
        <ellipse cx="88" cy="48" rx="8" ry="5" fill="#e36a22" transform="rotate(40 88 48)" />
      </g>
      <polygon points="38,28 22,8 46,22" fill="#e36a22" />
      <polygon points="82,28 98,8 74,22" fill="#e36a22" />
      <polygon points="36,26 28,14 44,22" fill="#f8c7ae" />
      <polygon points="84,26 92,14 76,22" fill="#f8c7ae" />
      <ellipse cx="60" cy="36" rx="24" ry="20" fill="#f28c28" />
      <Eyes />
      <ellipse cx="60" cy="44" rx="4" ry="3" fill="#1d2433" />
      <path d="M52 48 Q60 55 68 48" fill="none" stroke="#1d2433" strokeWidth="2.4" strokeLinecap="round" />
    </>
  );
}

function Owl() {
  return (
    <>
      <Feet fill="#c9843a" />
      <ellipse cx="60" cy="80" rx="28" ry="22" fill="#e7b15a" stroke="#8a5a22" strokeWidth="3" />
      <ellipse cx="60" cy="88" rx="14" ry="10" fill="#fffaf2" />
      <ellipse className="buddy-arm" cx="28" cy="82" rx="10" ry="6" fill="#e2b56a" />
      <ellipse cx="92" cy="82" rx="10" ry="6" fill="#e2b56a" />
      <g className="buddy-cheer-arms">
        <ellipse cx="30" cy="46" rx="10" ry="6" fill="#e2b56a" transform="rotate(-36 30 46)" />
        <ellipse cx="90" cy="46" rx="10" ry="6" fill="#e2b56a" transform="rotate(36 90 46)" />
      </g>
      <polygon points="40,24 30,6 48,18" fill="#c9843a" />
      <polygon points="80,24 90,6 72,18" fill="#c9843a" />
      <ellipse cx="60" cy="36" rx="24" ry="20" fill="#e7b15a" stroke="#8a5a22" strokeWidth="3" />
      <ellipse cx="48" cy="38" rx="10" ry="10" fill="#fffaf2" />
      <ellipse cx="72" cy="38" rx="10" ry="10" fill="#fffaf2" />
      <g className="buddy-eye-open">
        <circle cx="48" cy="38" r="5" fill="#1d2433" />
        <circle cx="72" cy="38" r="5" fill="#1d2433" />
        <circle cx="50" cy="36" r="1.6" fill="#fff" />
        <circle cx="74" cy="36" r="1.6" fill="#fff" />
      </g>
      <g className="buddy-eye-shut">
        <path d="M40 38 Q48 33 56 38" fill="none" stroke="#1d2433" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M64 38 Q72 33 80 38" fill="none" stroke="#1d2433" strokeWidth="2.6" strokeLinecap="round" />
      </g>
      <polygon points="60,42 56,48 64,48" fill="#e08a2c" />
    </>
  );
}

function Dino() {
  return (
    <>
      <Feet fill="#24915c" />
      <ellipse cx="60" cy="80" rx="28" ry="20" fill="#3cbf7a" />
      <ellipse cx="60" cy="88" rx="14" ry="10" fill="#e7fff1" />
      <path d="M86 84 Q108 96 96 70" fill="none" stroke="#24915c" strokeWidth="8" strokeLinecap="round" />
      <ellipse className="buddy-arm" cx="30" cy="82" rx="8" ry="5" fill="#2ea86c" />
      <ellipse cx="90" cy="78" rx="8" ry="5" fill="#2ea86c" />
      <g className="buddy-cheer-arms">
        <ellipse cx="32" cy="48" rx="8" ry="5" fill="#2ea86c" transform="rotate(-40 32 48)" />
        <ellipse cx="88" cy="48" rx="8" ry="5" fill="#2ea86c" transform="rotate(40 88 48)" />
      </g>
      <polygon points="46,22 52,6 58,22" fill="#24915c" />
      <polygon points="58,20 66,4 74,20" fill="#24915c" />
      <ellipse cx="60" cy="36" rx="22" ry="18" fill="#3cbf7a" />
      <Eyes />
      <path d="M52 46 Q60 53 68 46" fill="none" stroke="#1d2433" strokeWidth="2.4" strokeLinecap="round" />
    </>
  );
}

function Blob() {
  return (
    <>
      <Feet fill="#5b4ad4" />
      <path
        d="M60 16 C86 16 100 32 100 52 C100 78 84 96 60 96 C36 96 20 78 20 52 C20 32 34 16 60 16 Z"
        fill="#7c6bff"
      />
      <circle cx="40" cy="42" r="7" fill="#ff8ec8" />
      <circle cx="82" cy="38" r="5" fill="#ffd36a" />
      <ellipse className="buddy-arm" cx="24" cy="70" rx="9" ry="6" fill="#6a59f0" />
      <ellipse cx="96" cy="70" rx="9" ry="6" fill="#6a59f0" />
      <g className="buddy-cheer-arms">
        <ellipse cx="30" cy="36" rx="9" ry="6" fill="#6a59f0" transform="rotate(-32 30 36)" />
        <ellipse cx="90" cy="36" rx="9" ry="6" fill="#6a59f0" transform="rotate(32 90 36)" />
      </g>
      <Eyes y={48} />
      <path d="M48 64 Q60 74 72 64" fill="none" stroke="#1d2433" strokeWidth="2.8" strokeLinecap="round" />
    </>
  );
}
