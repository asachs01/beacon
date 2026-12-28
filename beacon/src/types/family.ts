export interface FamilyMember {
  id: string;
  name: string;
  avatar: string; // emoji or image URL
  color: string; // hex color
  /**
   * Write-only plaintext sent to Beacon to set or replace the PIN.
   * The server stores a hash and does not return this field.
   * `null` or `''` clears the PIN. Omit it to leave the stored PIN alone.
   */
  pin?: string | null;
  /** True when a PIN hash is stored. The digits are not on this device. */
  hasPin?: boolean;
  role: 'parent' | 'child';
  /**
   * Optional Home Assistant entity turned on when this child finishes today's
   * chores and off when they don't. Only `switch`, `input_boolean`, `light`,
   * and `fan` are honored. Omitted for members that don't use it — existing
   * member records stay valid without this field.
   */
  privilegeEntityId?: string;
  calendar_entity?: string; // HA calendar entity_id (primary calendar)
  /** Additional HA calendar entity_ids linked to this member (e.g. a
   *  kid's sports team calendar), so their events group under this member
   *  too instead of falling into the "Other" bucket. `calendar_entity`
   *  remains the primary/back-compat single-calendar field. */
  additional_calendar_entities?: string[];
  /**
   * Kid Display layout for this person.
   * `younger` is the original screen: avatar, greeting, clock, current
   * routine, assigned chores, and the celebration when those are done.
   * `older` keeps that and adds a read-only family calendar.
   * Omitted on older stored records; readers treat that as `younger`.
   */
  kidDisplayStyle?: KidDisplayStyle;
  /**
   * Younger Kid Display shows one huge Now card and a Next preview.
   * Omitted means on. Set false to show the picture grid instead.
   */
  kidNowNext?: boolean;
  /** Speaker buttons and a spoken celebration. Omitted means off. */
  kidReadAloud?: boolean;
  /**
   * The child can pick a color, avatar, and buddy on their display.
   * Omitted means allowed. Set false to keep those choices in Settings.
   */
  kidMakeItMine?: boolean;
  /** Companion on the Kid Display. Omitted means Beam. Older ids still render. */
  kidBuddy?: 'beam' | 'owl' | 'fox' | 'star';
  /**
   * Older calendar. `mine` is this child's events plus Family calendars.
   * `all` is every event the dashboard already shows. Omitted means mine.
   */
  kidCalendarScope?: 'mine' | 'all';
  /** Older Kid Display savings bar. The child cannot edit it. */
  kidSavingsGoal?: {
    name: string;
    amount_cents: number;
    image?: string;
  };
}

/** Layout of this person's Kid Display. Missing values are `younger`. */
export type KidDisplayStyle = 'younger' | 'older';

export function normalizeKidDisplayStyle(value: unknown): KidDisplayStyle {
  return value === 'older' ? 'older' : 'younger';
}

export function kidDisplayStyleMissing(value: unknown): boolean {
  return value !== 'younger' && value !== 'older';
}

export interface Chore {
  id: string;
  name: string;
  assigned_to: string[]; // member IDs
  frequency: 'daily' | 'weekly' | 'once';
  /**
   * Weekdays the chore runs on, 0 Sunday–6 Saturday. Missing or empty means
   * every day. On other days it is off the chart and does not break a streak.
   */
  daysOfWeek?: number[];
  /**
   * How many times a member can complete this chore per frequency period
   * (day for daily, week for weekly). Omit or leave unset for once per period.
   * Values <= 1 are treated the same as unset. Ignored for `once` chores.
   */
  max_completions?: number;
  value_cents: number;
  icon?: string; // emoji
  /** Kid Display photo: a server id or a data URL. */
  photo?: string;
  /** Optional local time HH:mm. Shown as a neutral chip, not a countdown. */
  dueBy?: string;
}

/**
 * Stored as `member_id` when a guest checks off a chore that is not assigned
 * to a family member. It is not a member, so it earns no points and no streak.
 */
export const UNCREDITED_MEMBER_ID = '';

/**
 * Guest check-offs of an assigned chore stay on that assignee. A guest
 * check-off of a chore that is not assigned to `memberId` is stored with
 * no member.
 */
export function memberCreditedForCompletion(
  memberId: string,
  assignedTo: readonly string[] | undefined,
  by?: 'guest',
): string {
  if (by === 'guest' && !(assignedTo ?? []).includes(memberId)) return UNCREDITED_MEMBER_ID;
  return memberId;
}

export interface ChoreCompletion {
  chore_id: string;
  member_id: string;
  completed_at: string; // ISO date string for serialization
  verified_by?: string; // member ID of verifying parent
  /**
   * Who checked the chore off when it was not a family member on this screen.
   * Omitted for ordinary check-offs so existing completion records stay valid.
   */
  by?: 'guest';
}

export interface Streak {
  member_id: string;
  current: number;
  longest: number;
  last_completed: string; // ISO timestamp of the completion that last counted
  /**
   * Chore day (YYYY-MM-DD) that last counted. Set on the next new chore day.
   * Older rows omit it and are not backfilled.
   */
  last_chore_day?: string;
}

export interface Routine {
  id: string;
  name: string;
  member_id: string;
  tasks: RoutineTask[];
  time_of_day: 'morning' | 'afternoon' | 'evening';
}

export interface RoutineTask {
  id: string;
  name: string;
  order: number;
  icon?: string;
  /** Kid Display photo: a server id or a data URL. */
  photo?: string;
  /** Optional local time HH:mm. Shown as a neutral chip, not a countdown. */
  dueBy?: string;
}

/** A member checking off one routine task on one day (mirrors ChoreCompletion) */
export interface RoutineTaskCompletion {
  routine_id: string;
  task_id: string;
  member_id: string;
  completed_at: string; // ISO date string for serialization
}

/** Earnings for a member over a time period */
export interface MemberEarnings {
  member_id: string;
  total_cents: number;
  chore_count: number;
}

/** Non-monetary "star" unit, selectable alongside currency symbols in
 *  Settings → Chores → Rewards for families that prefer points over money. */
export const STAR_CURRENCY = '\u2b50';

/** Format a chore's value_cents for display, honoring the star-currency
 *  option. In star mode the underlying value_cents is still the storage
 *  unit (so existing chore data / math is unchanged) but it's presented as
 *  a whole-number star count rather than a monetary amount with decimals. */
export function formatChoreValue(cents: number, currencySymbol: string): string {
  if (cents === 0) return '';
  if (currencySymbol === STAR_CURRENCY) {
    const stars = Math.round(cents / 100);
    return `${stars} ${STAR_CURRENCY}`;
  }
  return `${currencySymbol}${(cents / 100).toFixed(2)}`;
}

/** Color palette for family member assignment */
export const MEMBER_COLORS = [
  '#3b82f6', // blue
  '#22c55e', // green
  '#a855f7', // purple
  '#f97316', // orange
  '#ec4899', // pink
  '#14b8a6', // teal
  '#eab308', // yellow
  '#ef4444', // red
  '#6366f1', // indigo
  '#06b6d4', // cyan
  '#84cc16', // lime
  '#f43f5e', // rose
  '#8b5cf6', // violet
  '#d946ef', // fuchsia
  '#0ea5e9', // sky
  '#fb923c', // amber
  '#2dd4bf', // mint
  '#a3e635', // chartreuse
  '#c084fc', // lavender
  '#38bdf8', // light blue
] as const;

/** Avatar categories for the picker UI */
export interface AvatarCategory {
  label: string;
  emojis: string[];
}

export const AVATAR_CATEGORIES: AvatarCategory[] = [
  {
    label: 'People',
    emojis: [
      '👦', '👧', '👨', '👩', '👴', '👵', '🧑', '👶', '🧒', '👸', '🤴', '🦸',
      '👩‍🦰', '👨‍🦱', '🧔', '👱', '👩‍🦳', '👨‍🦳', '👩‍🦲', '🧑‍🦱',
      '🧑‍🦰', '🧑‍🦳', '👮', '🧙', '🧝', '🧛', '🧜', '🧚', '🦹', '🥷',
      '👼', '🤠', '🥸', '🤓', '😎', '🧑‍🚀', '🧑‍🎤', '🧑‍🎓', '🧑‍🍳', '🧑‍🔧',
    ],
  },
  {
    label: 'Animals',
    emojis: [
      '🐶', '🐱', '🐰', '🦊', '🐻', '🐼', '🦁', '🐮', '🐷', '🐸',
      '🦉', '🐝', '🦋', '🐢', '🐙', '🐧', '🦄', '🐬', '🐳', '🦈',
      '🦅', '🦜', '🐺', '🦝', '🐿️', '🦔', '🐾', '🦩', '🦖', '🐉',
    ],
  },
  {
    label: 'Nature',
    emojis: [
      '🌸', '🌻', '🌺', '🍀', '🌈', '⭐', '🌙', '☀️', '🔥',
      '❄️', '🌊', '⚡', '🌍', '🪐', '💫', '🍂', '🌿', '🌴',
    ],
  },
  {
    label: 'Sports & Hobbies',
    emojis: [
      '⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🏒', '🎸', '🎹', '🎨',
      '🎮', '🎯', '🎳', '🏄', '🚴', '🏋️', '🤸', '⛷️', '🏊', '🧗',
    ],
  },
  {
    label: 'Objects',
    emojis: [
      '🚀', '🎭', '🎪', '🎠', '🏰', '🗽', '⛺', '🎡', '🎢',
      '💎', '🔮', '🎀', '🧸', '🎒', '👑', '🦺', '🧢', '👓',
    ],
  },
  {
    label: 'Food',
    emojis: [
      '🍕', '🍦', '🧁', '🍩', '🎂', '🍔', '🌮', '🍣', '🥑',
      '🍪', '🧇', '🍫', '☕', '🧋', '🍓', '🍉', '🥝', '🍑',
    ],
  },
];

/** Flat list of all avatar emojis (for backwards compat) */
export const AVATAR_OPTIONS = AVATAR_CATEGORIES.flatMap((c) => c.emojis);
