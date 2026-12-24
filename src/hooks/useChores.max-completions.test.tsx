import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { publishChoreWeekStart } from '../api/chore-week-start';
import { useChores } from './useChores';

beforeEach(() => {
  localStorage.clear();
  publishChoreWeekStart(0);
});

describe('useChores max_completions', () => {
  it('increments up to the cap, stays due until then, and decrements on uncomplete', async () => {
    const { result } = renderHook(() => useChores());

    await act(async () => {
      await result.current.addChore({
        name: 'Feed Stella',
        assigned_to: ['ada'],
        frequency: 'daily',
        max_completions: 2,
        value_cents: 50,
      });
    });

    await waitFor(() => expect(result.current.chores).toHaveLength(1));
    const choreId = result.current.chores[0].id;

    expect(result.current.getChorePeriodProgress(choreId, 'ada')).toEqual({
      count: 0,
      max: 2,
      done: false,
    });
    expect(result.current.isChoreCompletedToday(choreId, 'ada')).toBe(false);

    await act(async () => {
      await result.current.completeChore(choreId, 'ada');
    });

    expect(result.current.getChorePeriodProgress(choreId, 'ada')).toEqual({
      count: 1,
      max: 2,
      done: false,
    });
    expect(result.current.isChoreCompletedToday(choreId, 'ada')).toBe(false);
    expect(result.current.getMemberProgress('ada')).toEqual({ completed: 0, total: 1 });

    await act(async () => {
      await result.current.completeChore(choreId, 'ada');
    });

    expect(result.current.getChorePeriodProgress(choreId, 'ada')).toEqual({
      count: 2,
      max: 2,
      done: true,
    });
    expect(result.current.isChoreCompletedToday(choreId, 'ada')).toBe(true);
    expect(result.current.getMemberProgress('ada')).toEqual({ completed: 1, total: 1 });

    await act(async () => {
      await result.current.completeChore(choreId, 'ada');
    });
    expect(result.current.getChorePeriodProgress(choreId, 'ada').count).toBe(2);

    await act(async () => {
      await result.current.uncompleteChore(choreId, 'ada');
    });
    expect(result.current.getChorePeriodProgress(choreId, 'ada')).toEqual({
      count: 1,
      max: 2,
      done: false,
    });
    expect(result.current.isChoreCompletedToday(choreId, 'ada')).toBe(false);

    await act(async () => {
      await result.current.uncompleteChore(choreId, 'ada');
    });
    expect(result.current.getChorePeriodProgress(choreId, 'ada')).toEqual({
      count: 0,
      max: 2,
      done: false,
    });
  });

  it('allows multiple weekly completions before marking the week done', async () => {
    const { result } = renderHook(() => useChores());

    await act(async () => {
      await result.current.addChore({
        name: 'Help with dishes',
        assigned_to: ['ada'],
        frequency: 'weekly',
        max_completions: 3,
        value_cents: 100,
      });
    });

    await waitFor(() => expect(result.current.chores).toHaveLength(1));
    const choreId = result.current.chores[0].id;

    await act(async () => {
      await result.current.completeChore(choreId, 'ada');
      await result.current.completeChore(choreId, 'ada');
    });

    expect(result.current.getChorePeriodProgress(choreId, 'ada')).toEqual({
      count: 2,
      max: 3,
      done: false,
    });
    expect(result.current.isChoreCompletedToday(choreId, 'ada')).toBe(false);

    await act(async () => {
      await result.current.completeChore(choreId, 'ada');
    });

    expect(result.current.getChorePeriodProgress(choreId, 'ada')).toEqual({
      count: 3,
      max: 3,
      done: true,
    });
    expect(result.current.isChoreCompletedToday(choreId, 'ada')).toBe(true);
  });
});
