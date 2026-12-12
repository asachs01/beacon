import { useEffect, useState } from 'react';
import {
  coerceMealieEntry,
  coerceMealieStatus,
  mealiePlanUrl,
  mealieStatusUrl,
  type MealieEntry,
  type MealieStatus,
} from '../api/mealie';

/**
 * Read-only Mealie overlay for one date range.
 * Mealie rows are never written to beacon-store or beacon_meal_plans.
 * When Mealie is not configured, the meal-plan endpoint is not called.
 */
export function useMealieMeals(start: string, end: string): {
  entries: MealieEntry[];
  status: MealieStatus | null;
  unavailable: boolean;
  configured: boolean;
} {
  const [entries, setEntries] = useState<MealieEntry[]>([]);
  const [status, setStatus] = useState<MealieStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const applyIdle = () => {
      if (cancelled) return;
      setEntries([]);
      setUnavailable(false);
    };

    (async () => {
      try {
        const statusRes = await fetch(mealieStatusUrl(), { cache: 'no-store', signal: controller.signal });
        if (cancelled) return;
        if (!statusRes.ok) {
          setStatus(null);
          applyIdle();
          return;
        }
        const next = coerceMealieStatus(await statusRes.json());
        if (cancelled) return;
        setStatus(next);
        if (!next?.configured) {
          applyIdle();
          return;
        }
        const planRes = await fetch(mealiePlanUrl(start, end), { cache: 'no-store', signal: controller.signal });
        if (cancelled) return;
        if (!planRes.ok) {
          setEntries([]);
          setUnavailable(true);
          return;
        }
        const plan = await planRes.json() as { error?: unknown; entries?: unknown };
        if (plan.error) {
          setEntries([]);
          setUnavailable(true);
          return;
        }
        const rows = Array.isArray(plan.entries)
          ? plan.entries.map((row) => coerceMealieEntry(row)).filter((row): row is MealieEntry => row != null)
          : [];
        setEntries(rows);
        setUnavailable(false);
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setStatus(null);
        applyIdle();
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [start, end]);

  return {
    entries,
    status,
    unavailable,
    configured: status?.configured === true,
  };
}
