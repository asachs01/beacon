import { UNCREDITED_MEMBER_ID } from '../types/family';
import { guestCompletionBy } from './guest-mode';
import { choreDayKey } from '../api/date-keys';
import { choreDayStatus, coveringCompletions } from '../api/chore-due';
import { getChoreResetTime } from '../api/chore-reset-time';
import { getChoreWeekStart } from '../api/chore-week-start';

/**
 * Dashboard and calendar task lists share one checkbox per chore. Guest
 * check-offs go through `guestCompletionBy`, the same marker as the Chores
 * screen. An assigned chore is stored on that assignee (family or guest).
 * An unassigned chore is stored with no member, so it awards no points and
 * no streak.
 */

export interface ChecklistChore {
  id: string;
  assigned_to: readonly string[];
  frequency?: 'daily' | 'weekly' | 'once';
}

export interface ChecklistMember {
  id: string;
}

export interface ChecklistCompletion {
  chore_id: string;
  member_id: string;
  completed_at?: string;
  by?: string;
}

export function checklistToggleMemberId(
  chore: ChecklistChore | undefined,
  members: readonly ChecklistMember[],
  _guestActive: boolean,
): string {
  if (chore) {
    const assignee = chore.assigned_to.find((id) => members.some((member) => member.id === id));
    if (assignee) return assignee;
    return UNCREDITED_MEMBER_ID;
  }
  return members[0]?.id ?? '__none__';
}

function chartInput(
  chore: ChecklistChore,
  memberId: string,
  completions: readonly ChecklistCompletion[],
) {
  const resetTime = getChoreResetTime();
  return {
    chore,
    choreDay: choreDayKey(undefined, null, resetTime),
    completions,
    memberId: chore.assigned_to.length === 0 ? null : memberId,
    timeZone: null,
    resetTime,
    weekStartsOn: getChoreWeekStart(),
  };
}

export function checklistCompletedIds(input: {
  chores: readonly ChecklistChore[];
  members: readonly ChecklistMember[];
  completions: readonly ChecklistCompletion[];
  guestActive: boolean;
}): Set<string> {
  const ids = new Set<string>();
  for (const chore of input.chores) {
    const memberId = checklistToggleMemberId(chore, input.members, input.guestActive);
    if (choreDayStatus(chartInput(chore, memberId, input.completions)).state === 'done') {
      ids.add(chore.id);
    }
  }
  return ids;
}

export function checklistGuestCheckedIds(input: {
  chores: readonly ChecklistChore[];
  members: readonly ChecklistMember[];
  completions: readonly ChecklistCompletion[];
  guestActive: boolean;
}): Set<string> {
  const ids = new Set<string>();
  for (const chore of input.chores) {
    const memberId = checklistToggleMemberId(chore, input.members, input.guestActive);
    const guest = coveringCompletions(chartInput(chore, memberId, input.completions))
      .some((entry) => entry.by === 'guest');
    if (guest) ids.add(chore.id);
  }
  return ids;
}

export interface ChecklistTogglePlan {
  memberId: string;
  action: 'complete' | 'uncomplete';
  /** Passed straight through to `completeChore`. Set only for a guest check-off. */
  by?: 'guest';
}

export function planChecklistToggle(input: {
  choreId: string;
  chores: readonly ChecklistChore[];
  members: readonly ChecklistMember[];
  completions: readonly ChecklistCompletion[];
  guestActive: boolean;
}): ChecklistTogglePlan {
  const chore = input.chores.find((entry) => entry.id === input.choreId);
  const memberId = checklistToggleMemberId(chore, input.members, input.guestActive);
  const done = chore
    ? choreDayStatus(chartInput(chore, memberId, input.completions)).state !== 'due'
    : false;
  if (done) return { memberId, action: 'uncomplete' };
  const by = guestCompletionBy(input.guestActive);
  return {
    memberId,
    action: 'complete',
    ...(by ? { by } : {}),
  };
}
