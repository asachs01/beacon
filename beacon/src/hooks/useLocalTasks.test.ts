import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_TASKS_CHANGED_EVENT, useLocalTasks, type LocalTask } from './useLocalTasks';

const KEY = 'beacon-local-tasks';

function task(summary: string): LocalTask {
  return { id: summary, summary, status: 'needs_action', listId: 'beacon-shopping', createdAt: '2027-01-01T00:00:00.000Z' };
}

let stored: LocalTask[] | null;
let puts: LocalTask[][];
let getStatus: number;

beforeEach(() => {
  puts = [];
  getStatus = 200;
  window.__BEACON_CONFIG__ = {};
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.includes('/beacon-data/')) return new Response('null');
    if (init?.method === 'PUT') {
      if (!url.endsWith(`/beacon-data/${KEY}`)) return new Response('{}');
      stored = JSON.parse(String(init.body)) as LocalTask[];
      puts.push(stored);
      return new Response('{}');
    }
    if (getStatus >= 500 || getStatus === 0) {
      if (getStatus === 0) throw new Error('offline');
      return new Response('{"error":"unavailable"}', { status: getStatus });
    }
    if (getStatus === 404) return new Response('Not found', { status: 404 });
    if (!url.endsWith(`/beacon-data/${KEY}`)) return new Response('null');
    return new Response(JSON.stringify(stored), { status: 200 });
  }));
});

afterEach(() => {
  delete window.__BEACON_CONFIG__;
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('useLocalTasks with a Beacon server', () => {
  it('never saves the stale browser copy over an item the server already has', async () => {
    localStorage.setItem(KEY, JSON.stringify([task('Bread')]));
    stored = [task('Bread'), task('milk')];
    const { result } = renderHook(() => useLocalTasks());

    await waitFor(() => expect(result.current.tasks).toHaveLength(2));
    expect(puts).toEqual([]);
    expect(JSON.parse(localStorage.getItem(KEY) ?? '[]')).toHaveLength(2);
  });

  it('reloads after a voice add so the next edit keeps the new item', async () => {
    stored = [task('Bread')];
    const { result } = renderHook(() => useLocalTasks());
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));

    stored = [task('Bread'), task('milk')];
    act(() => { window.dispatchEvent(new Event(LOCAL_TASKS_CHANGED_EVENT)); });
    await waitFor(() => expect(result.current.tasks).toHaveLength(2));
    expect(puts).toEqual([]);

    act(() => result.current.toggleTask('Bread'));
    await waitFor(() => expect(stored?.map((t) => [t.summary, t.status])).toEqual([
      ['Bread', 'completed'],
      ['milk', 'needs_action'],
    ]));
  });

  it('still uploads tasks that exist only in this browser', async () => {
    localStorage.setItem(KEY, JSON.stringify([task('Bread')]));
    stored = null;
    renderHook(() => useLocalTasks());
    await waitFor(() => expect(stored?.map((t) => t.summary)).toEqual(['Bread']));
  });

  it('treats a 404 like an empty store and still uploads the browser copy', async () => {
    localStorage.setItem(KEY, JSON.stringify([task('Bread')]));
    stored = [task('milk')];
    getStatus = 404;
    renderHook(() => useLocalTasks());
    await waitFor(() => expect(stored?.map((t) => t.summary)).toEqual(['Bread']));
  });

  it('never writes the browser copy back after a server error or outage', async () => {
    localStorage.setItem(KEY, JSON.stringify([task('Bread')]));
    stored = [task('Bread'), task('milk')];

    for (const status of [500, 503, 0] as const) {
      puts = [];
      getStatus = status;
      const { unmount } = renderHook(() => useLocalTasks());
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
      expect(puts, `status ${status}`).toEqual([]);
      expect(stored?.map((t) => t.summary), `status ${status}`).toEqual(['Bread', 'milk']);
      unmount();
    }
  });
});
