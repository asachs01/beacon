import { useState, useCallback, useMemo, useEffect, useSyncExternalStore } from 'react';
import { FamilyStore } from '../api/family';
import { getChoreResetTime, subscribeChoreResetTime } from '../api/chore-reset-time';
import { getChoreWeekStart, subscribeChoreWeekStart } from '../api/chore-week-start';
import {
  choreDayStatus,
  coveringCompletions,
  isOnChart,
  isScheduledOn,
  normalizeDaysOfWeek,
  periodProgress,
} from '../api/chore-due';
import { choreDayKey } from '../api/date-keys';
import { useTickingNow } from './useLocalCalendarDay';
import { Chore, ChoreCompletion, Streak, MemberEarnings, UNCREDITED_MEMBER_ID } from '../types/family';

export function useChores() {
  const resetTime = useSyncExternalStore(subscribeChoreResetTime, getChoreResetTime, getChoreResetTime);
  const weekStartsOn = useSyncExternalStore(subscribeChoreWeekStart, getChoreWeekStart, getChoreWeekStart);
  const store = useMemo(() => new FamilyStore(), []);
  const [chores, setChores] = useState<Chore[]>(() => store.getChoresSync());
  const [completions, setCompletions] = useState<ChoreCompletion[]>(() => store.getCompletionsSync());
  const [streaks, setStreaks] = useState<Streak[]>([]);
  const [loaded, setLoaded] = useState(false);
  // 30s keeps a custom chore-reset time (not just midnight). The tick also
  // jumps on local midnight and when the page wakes, so a wall display does
  // not wait out a suspended timer.
  const now = useTickingNow(30_000);

  const today = choreDayKey(now, null, resetTime);

  const refresh = useCallback(async () => {
    const [c, all, s] = await Promise.all([
      store.getChores(),
      store.getCompletions(),
      store.getStreaks(),
    ]);
    setChores(c);
    setCompletions(all);
    setStreaks(s);
  }, [store]);

  useEffect(() => {
    let cancelled = false;
    refresh().finally(() => {
      if (!cancelled) setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const completionsToday = useMemo(
    () => completions.filter((entry) => choreDayKey(entry.completed_at, null, resetTime) === today),
    [completions, resetTime, today],
  );

  const statusFor = useCallback((chore: Chore, memberId: string | null) => {
    return choreDayStatus({
      chore,
      choreDay: today,
      completions,
      memberId,
      timeZone: null,
      resetTime,
      weekStartsOn,
    });
  }, [today, completions, resetTime, weekStartsOn]);

  const addChore = useCallback(
    async (chore: Omit<Chore, 'id'>) => {
      await store.addChore(chore);
      await refresh();
    },
    [store, refresh]
  );

  const updateChore = useCallback(
    async (id: string, data: Partial<Omit<Chore, 'id'>>) => {
      await store.updateChore(id, data);
      await refresh();
    },
    [store, refresh]
  );

  const removeChore = useCallback(
    async (id: string) => {
      await store.removeChore(id);
      await refresh();
    },
    [store, refresh]
  );

  const completeChore = useCallback(
    async (choreId: string, memberId: string, by?: 'guest') => {
      await store.completeChore(choreId, memberId, undefined, resetTime, by);
      await refresh();
    },
    [store, refresh, resetTime]
  );

  const uncompleteChore = useCallback(
    async (choreId: string, memberId: string) => {
      await store.uncompleteChore(choreId, memberId, resetTime);
      await refresh();
    },
    [store, refresh, resetTime]
  );

  const isChoreCompletedToday = useCallback(
    (choreId: string, memberId: string): boolean => {
      const chore = chores.find((entry) => entry.id === choreId);
      if (!chore) return false;
      return statusFor(chore, memberId).state === 'done';
    },
    [chores, statusFor]
  );

  const getChorePeriodProgress = useCallback(
    (choreId: string, memberId: string | null): { count: number; max: number; done: boolean } => {
      const chore = chores.find((entry) => entry.id === choreId);
      if (!chore) return { count: 0, max: 1, done: false };
      return periodProgress({
        chore,
        choreDay: today,
        completions,
        memberId,
        timeZone: null,
        resetTime,
        weekStartsOn,
      });
    },
    [chores, today, completions, resetTime, weekStartsOn]
  );

  const isChoreOnChart = useCallback(
    (choreId: string, memberId: string | null): boolean => {
      const chore = chores.find((entry) => entry.id === choreId);
      if (!chore) return false;
      return isOnChart(statusFor(chore, memberId).state);
    },
    [chores, statusFor]
  );

  const isChoreCheckedByGuest = useCallback(
    (choreId: string, memberId: string | null): boolean => {
      const chore = chores.find((entry) => entry.id === choreId);
      if (!chore) return false;
      return coveringCompletions({
        chore,
        choreDay: today,
        completions,
        memberId,
        timeZone: null,
        resetTime,
        weekStartsOn,
      }).some((entry) => entry.by === 'guest');
    },
    [chores, completions, today, resetTime, weekStartsOn]
  );

  const getStreakForMember = useCallback(
    (memberId: string): Streak => {
      return (
        streaks.find((s) => s.member_id === memberId) ?? {
          member_id: memberId,
          current: 0,
          longest: 0,
          last_completed: '',
        }
      );
    },
    [streaks]
  );

  const getChoresForMember = useCallback(
    (memberId: string): Chore[] => {
      return chores.filter((chore) => (
        chore.assigned_to.includes(memberId) && isOnChart(statusFor(chore, memberId).state)
      ));
    },
    [chores, statusFor]
  );

  const getMemberProgress = useCallback(
    (memberId: string): { completed: number; total: number } => {
      const memberChores = chores.filter((chore) => (
        chore.assigned_to.includes(memberId) && isOnChart(statusFor(chore, memberId).state)
      ));
      const completed = memberChores.filter((chore) => statusFor(chore, memberId).state === 'done').length;
      return { completed, total: memberChores.length };
    },
    [chores, statusFor]
  );

  const chartChores = useMemo(() => chores.filter((chore) => {
    if (chore.assigned_to.length === 0) return isOnChart(statusFor(chore, null).state);
    return chore.assigned_to.some((memberId) => isOnChart(statusFor(chore, memberId).state));
  }), [chores, statusFor]);

  /** Chores with days of the week that do not run today, for editing (#319). */
  const offDayChores = useMemo(() => chores.filter((chore) => (
    normalizeDaysOfWeek(chore.daysOfWeek).length > 0 && !isScheduledOn(chore, today)
  )), [chores, today]);

  const getEarningsForPeriod = useCallback(
    async (startDate: string, endDate: string): Promise<MemberEarnings[]> => {
      const period = await store.getCompletionsForPeriod(startDate, endDate);
      const choreMap = new Map(chores.map((c) => [c.id, c]));
      const earningsMap = new Map<string, MemberEarnings>();

      for (const comp of period) {
        if (comp.member_id === UNCREDITED_MEMBER_ID) continue;
        const chore = choreMap.get(comp.chore_id);
        if (!chore) continue;

        const existing = earningsMap.get(comp.member_id) ?? {
          member_id: comp.member_id,
          total_cents: 0,
          chore_count: 0,
        };
        existing.total_cents += chore.value_cents;
        existing.chore_count += 1;
        earningsMap.set(comp.member_id, existing);
      }

      return Array.from(earningsMap.values()).sort(
        (a, b) => b.total_cents - a.total_cents
      );
    },
    [chores, store]
  );

  return {
    chores,
    chartChores,
    offDayChores,
    weekStartsOn,
    completions,
    completionsToday,
    streaks,
    loaded,
    addChore,
    updateChore,
    removeChore,
    completeChore,
    uncompleteChore,
    isChoreCompletedToday,
    getChorePeriodProgress,
    isChoreOnChart,
    isChoreCheckedByGuest,
    getStreakForMember,
    getChoresForMember,
    getMemberProgress,
    getEarningsForPeriod,
    refresh,
  };
}
