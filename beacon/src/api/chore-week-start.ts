/**
 * Settings → General → Week Starts On, published once so the chore chart
 * and privilege check read the same value. 0 is Sunday (the app default).
 * 1 is Monday.
 */

type Listener = () => void;

let current: 0 | 1 = 0;
const listeners = new Set<Listener>();

export function publishChoreWeekStart(value: unknown): void {
  const next: 0 | 1 = value === 1 ? 1 : 0;
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

export function getChoreWeekStart(): 0 | 1 {
  return current;
}

export function subscribeChoreWeekStart(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
