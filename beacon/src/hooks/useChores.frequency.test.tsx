import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { choreDayKey } from '../api/date-keys';
import { choreDayStatus, choreWeekStart } from '../api/chore-due';
import { publishChoreWeekStart } from '../api/chore-week-start';
import { useChores } from './useChores';

beforeEach(() => {
  publishChoreWeekStart(0);
});

describe('useChores frequency', () => {
  it('lists unfinished weekly and one-time chores and retires a finished one-time chore', async () => {
    const { result } = renderHook(() => useChores());

    await act(async () => {
      await result.current.addChore({
        name: 'Trash',
        assigned_to: ['ada'],
        frequency: 'weekly',
        value_cents: 100,
      });
      await result.current.addChore({
        name: 'Garage',
        assigned_to: ['ada'],
        frequency: 'once',
        value_cents: 500,
      });
    });

    await waitFor(() => {
      expect(result.current.chores).toHaveLength(2);
    });

    const trash = result.current.chores.find((chore) => chore.name === 'Trash');
    const garage = result.current.chores.find((chore) => chore.name === 'Garage');
    expect(trash?.id).toBeTruthy();
    expect(garage?.id).toBeTruthy();

    expect(result.current.getChoresForMember('ada').map((chore) => chore.id).sort()).toEqual(
      [trash!.id, garage!.id].sort(),
    );
    expect(result.current.isChoreCompletedToday(trash!.id, 'ada')).toBe(false);
    expect(result.current.isChoreCompletedToday(garage!.id, 'ada')).toBe(false);
    expect(result.current.getMemberProgress('ada')).toEqual({ completed: 0, total: 2 });

    const today = choreDayKey(undefined, null, null);
    const weekStart = choreWeekStart(today, 0);
    const [year, month, day] = weekStart.split('-').map(Number);
    const inWeek = new Date(year, month - 1, day, 12, 0, 0).toISOString();
    const previousWeek = new Date(year, month - 1, day - 8, 12, 0, 0).toISOString();

    localStorage.setItem('beacon_completions', JSON.stringify([
      { chore_id: trash!.id, member_id: 'ada', completed_at: inWeek },
      { chore_id: garage!.id, member_id: 'ada', completed_at: previousWeek },
    ]));

    await act(async () => {
      await result.current.refresh();
    });

    const trashStatus = choreDayStatus({
      chore: trash!,
      choreDay: today,
      completions: result.current.completions,
      memberId: 'ada',
      timeZone: null,
      weekStartsOn: 0,
    });
    const garageStatus = choreDayStatus({
      chore: garage!,
      choreDay: today,
      completions: result.current.completions,
      memberId: 'ada',
      timeZone: null,
      weekStartsOn: 0,
    });

    expect(trashStatus).toEqual({ state: 'done', due: false });
    expect(garageStatus.state).toBe('retired');
    expect(result.current.isChoreCompletedToday(trash!.id, 'ada')).toBe(trashStatus.state === 'done');
    expect(result.current.getChoresForMember('ada').some((chore) => chore.id === trash!.id)).toBe(true);
    expect(result.current.getChoresForMember('ada').some((chore) => chore.id === garage!.id)).toBe(false);
    expect(result.current.chartChores.some((chore) => chore.id === garage!.id)).toBe(false);
    expect(result.current.getMemberProgress('ada')).toEqual({ completed: 1, total: 1 });

    const earned = await result.current.getEarningsForPeriod('1970-01-01', '2999-12-31');
    expect(earned).toEqual([
      expect.objectContaining({ member_id: 'ada', total_cents: 600, chore_count: 2 }),
    ]);
  });
});
