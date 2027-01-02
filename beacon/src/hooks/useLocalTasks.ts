import { useState, useCallback, useEffect, useRef } from 'react';
import { loadDataSync, loadServerDataResult, saveData, type ServerDataLoad } from '../api/beacon-store';

/**
 * Built-in local task/todo list synced via beacon-store.
 * Server is source of truth in add-on mode; localStorage is offline cache.
 */

export interface LocalTask {
  id: string;
  summary: string;
  status: 'needs_action' | 'completed';
  listId: string;
  createdAt: string;
  completedAt?: string;
}

export interface LocalTaskList {
  id: string;
  name: string;
}

const STORAGE_KEY = 'beacon-local-tasks';
const LISTS_KEY = 'beacon-local-task-lists';

/** Fired on window after the server changed the stored tasks, such as a voice add. */
export const LOCAL_TASKS_CHANGED_EVENT = 'beacon-local-tasks-changed';

// Default built-in lists
const DEFAULT_LISTS: LocalTaskList[] = [
  { id: 'beacon-todo', name: 'To-Do' },
  { id: 'beacon-shopping', name: 'Shopping List' },
];

function cacheLocally(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* localStorage unavailable */
  }
}

export function useLocalTasks() {
  // Initialize with localStorage data immediately
  const [lists, setLists] = useState<LocalTaskList[]>(() =>
    loadDataSync<LocalTaskList[]>(LISTS_KEY, DEFAULT_LISTS)
  );
  const [tasks, setTasks] = useState<LocalTask[]>(() =>
    loadDataSync<LocalTask[]>(STORAGE_KEY, [])
  );

  // Last value read from storage. Saving one of these back would overwrite the
  // server with an unchanged copy and could drop an item added in between.
  const loadedLists = useRef(lists);
  const loadedTasks = useRef(tasks);

  const applyServerLoad = useCallback(<T,>(
    result: ServerDataLoad<T>,
    key: string,
    fallback: T,
    loaded: { current: T },
    setValue: (value: T) => void,
  ) => {
    if (result.status === 'unavailable') {
      // Keep the last good copy. Do not fall back to the browser cache or save.
      return;
    }
    if (result.status === 'ok') {
      cacheLocally(key, result.data);
      loaded.current = result.data;
      setValue(result.data);
      return;
    }
    // Empty server: this browser's copy is used and then saved there.
    setValue(loadDataSync<T>(key, fallback));
  }, []);

  /** Re-fetch tasks and lists from server. */
  const refresh = useCallback(async () => {
    const [serverLists, serverTasks] = await Promise.all([
      loadServerDataResult<LocalTaskList[]>(LISTS_KEY),
      loadServerDataResult<LocalTask[]>(STORAGE_KEY),
    ]);
    applyServerLoad(serverLists, LISTS_KEY, DEFAULT_LISTS, loadedLists, setLists);
    applyServerLoad(serverTasks, STORAGE_KEY, [], loadedTasks, setTasks);
  }, [applyServerLoad]);

  // Fetch from server on mount
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Re-fetch when the app becomes visible (mirror ha-entity-store pattern)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void refresh();
      }
    };
    const handleChanged = () => { void refresh(); };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener(LOCAL_TASKS_CHANGED_EVENT, handleChanged);
    return () => {
      window.removeEventListener(LOCAL_TASKS_CHANGED_EVENT, handleChanged);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [refresh]);

  // Persist on change
  useEffect(() => { if (lists !== loadedLists.current) saveData(LISTS_KEY, lists); }, [lists]);
  useEffect(() => { if (tasks !== loadedTasks.current) saveData(STORAGE_KEY, tasks); }, [tasks]);

  const getTasksForList = useCallback((listId: string) => {
    return tasks.filter(t => t.listId === listId);
  }, [tasks]);

  const addTask = useCallback((listId: string, summary: string) => {
    const task: LocalTask = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      summary,
      status: 'needs_action',
      listId,
      createdAt: new Date().toISOString(),
    };
    setTasks(prev => [...prev, task]);
    return task;
  }, []);

  const toggleTask = useCallback((taskId: string) => {
    setTasks(prev => prev.map(t =>
      t.id === taskId
        ? t.status === 'needs_action'
          ? { ...t, status: 'completed', completedAt: new Date().toISOString() }
          : { ...t, status: 'needs_action', completedAt: undefined }
        : t
    ));
  }, []);

  const removeTask = useCallback((taskId: string) => {
    setTasks(prev => prev.filter(t => t.id !== taskId));
  }, []);

  const addList = useCallback((name: string) => {
    const list: LocalTaskList = {
      id: `beacon-${Date.now()}`,
      name,
    };
    setLists(prev => [...prev, list]);
    return list;
  }, []);

  const removeList = useCallback((listId: string) => {
    setLists(prev => prev.filter(l => l.id !== listId));
    setTasks(prev => prev.filter(t => t.listId !== listId));
  }, []);

  return {
    lists,
    tasks,
    getTasksForList,
    addTask,
    toggleTask,
    removeTask,
    addList,
    removeList,
    refresh,
  };
}
