import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { GroceryList } from '../types/grocery';
import { AnyListClient } from '../api/anylist';
import { callHaService, hasToken } from '../api/ha-rest';
import { useGrocery } from '../hooks/useGrocery';
import { useLocalTasks } from '../hooks/useLocalTasks';
import { useTranslation } from '../i18n';

interface TodoItem {
  uid: string;
  summary: string;
  status: 'needs_action' | 'completed';
}

/** Unified list entry (HA, local, or the Grocy shopping list). */
interface UnifiedList {
  id: string;
  name: string;
  source: 'ha' | 'local' | 'grocy';
}

const GROCY_LIST_ID = 'grocy';

/** Keywords that identify a list as grocery/shopping (vs tasks) */
const GROCERY_KEYWORDS = [
  'grocer', 'shopping', 'costco', 'walmart', 'target', 'store',
  'pantry', 'fridge', 'freezer', 'inventory', 'meal',
];

function isGroceryList(name: string): boolean {
  const lower = name.toLowerCase();
  return GROCERY_KEYWORDS.some(kw => lower.includes(kw));
}

export type ListViewMode = 'grocery' | 'tasks';

interface GroceryViewProps {
  defaultListId?: string;
  /** Which lists to show: 'grocery' for shopping lists, 'tasks' for everything else */
  mode?: ListViewMode;
  /** Explicit list of HA todo entity IDs that are grocery/shopping lists */
  groceryListIds?: string[];
  /** Settings → Integrations → Grocy. Off leaves this screen on HA and local lists. */
  grocyEnabled?: boolean;
  /** Home Assistant connection used by useGrocery. Ignored when Grocy is off. */
  connected?: boolean;
}

export function GroceryView({
  defaultListId,
  mode = 'grocery',
  groceryListIds = [],
  grocyEnabled = false,
  connected = false,
}: GroceryViewProps) {
  const { t } = useTranslation();
  const [haLists, setHaLists] = useState<GroceryList[]>([]);
  const [haDiscoveryComplete, setHaDiscoveryComplete] = useState(false);
  const [selectedListId, setSelectedListId] = useState('');
  const [haItems, setHaItems] = useState<TodoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [inputValue, setInputValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completedCollapsed, setCompletedCollapsed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const anylistRef = useRef(new AnyListClient());

  const localTasks = useLocalTasks();
  const grocyActive = grocyEnabled && mode === 'grocery';
  const grocy = useGrocery(grocyActive ? connected : false, grocyActive);

  // Merge HA lists + local lists, then filter by mode
  const allLists = useMemo<UnifiedList[]>(() => {
    const ha: UnifiedList[] = haLists.map(l => ({ id: l.id, name: l.name, source: 'ha' }));
    const local: UnifiedList[] = localTasks.lists.map(l => ({ id: l.id, name: l.name, source: 'local' }));
    const merged = [...local, ...ha];

    // Determine if an HA list is a grocery list:
    // - If groceryListIds is configured (non-empty), use it as source of truth
    // - Otherwise fall back to keyword classification (for backward compatibility / new installs)
    const isGroceryHA = (id: string, name: string): boolean => {
      if (groceryListIds.length > 0) {
        return groceryListIds.includes(id);
      }
      return isGroceryList(name);
    };

    // Filter by mode: grocery lists vs task lists
    const filtered = mode === 'grocery'
      ? merged.filter(l =>
        l.id === 'beacon-shopping' ||
        (defaultListId != null && defaultListId !== '' && l.id === defaultListId) ||
        (l.source === 'ha' && isGroceryHA(l.id, l.name))
      )
      : merged.filter(l =>
        l.id === 'beacon-todo' || (l.source === 'ha' && !isGroceryHA(l.id, l.name))
      );

    if (!grocyActive) return filtered;
    return [{ id: GROCY_LIST_ID, name: 'Grocy', source: 'grocy' }, ...filtered];
  }, [haLists, localTasks.lists, mode, defaultListId, groceryListIds, grocyActive]);

  const selectedList = allLists.find(l => l.id === selectedListId);
  const waitingForDefault = !selectedList && !!defaultListId && !haDiscoveryComplete;
  const isHa = selectedList?.source === 'ha';
  const isLocal = selectedList?.source === 'local';
  const isGrocy = selectedList?.source === 'grocy';

  // Items for current list
  const items = useMemo<TodoItem[]>(() => {
    if (isGrocy) {
      return (grocy.list?.items ?? []).map((item) => ({
        uid: item.id,
        summary: item.name,
        status: item.checked ? 'completed' as const : 'needs_action' as const,
      }));
    }
    if (isLocal) {
      return localTasks.getTasksForList(selectedListId).map(t => ({
        uid: t.id,
        summary: t.summary,
        status: t.status,
      }));
    }
    return isHa ? haItems : [];
  }, [isGrocy, grocy.list, isLocal, selectedListId, localTasks, isHa, haItems]);

  // Discover HA todo lists (only if HA token is available)
  useEffect(() => {
    let cancelled = false;

    async function discover() {
      if (!hasToken()) {
        setHaDiscoveryComplete(true);
        return;
      }

      try {
        const foundLists = await anylistRef.current.getLists();
        if (cancelled) return;
        setHaLists(foundLists);
      } catch (err) {
        console.warn('GroceryView: Failed to discover HA lists', err);
      } finally {
        if (!cancelled) setHaDiscoveryComplete(true);
      }
    }

    discover();
    return () => { cancelled = true; };
  }, []);

  // Preserve valid selections and wait for discovery before falling back from a default.
  useEffect(() => {
    if (selectedList) return;
    if (defaultListId && allLists.some(l => l.id === defaultListId)) {
      setSelectedListId(defaultListId);
    } else if (!waitingForDefault && allLists.length > 0) {
      setSelectedListId(allLists[0].id);
    }
  }, [allLists, selectedList, defaultListId, waitingForDefault]);

  // Load HA items via todo.get_items
  const loadHaItems = useCallback(async (entityId: string) => {
    if (!entityId) return;
    setLoading(true);

    try {
      const result = await callHaService('todo', 'get_items', {
        entity_id: entityId,
      }, true) as {
        service_response?: Record<string, { items?: TodoItem[] }>;
      };

      const entityResponse = result?.service_response?.[entityId];
      setHaItems(entityResponse?.items ?? []);
    } catch (err) {
      console.warn('GroceryView: Failed to load items', err);
      setHaItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Reload when selected list changes (HA lists only)
  useEffect(() => {
    if (!isHa) {
      setLoading(false);
      return;
    }
    loadHaItems(selectedListId);
  }, [selectedListId, isHa, loadHaItems]);

  // Refresh HA lists every 30 seconds
  useEffect(() => {
    if (!isHa) return;
    const interval = setInterval(() => loadHaItems(selectedListId), 30_000);
    return () => clearInterval(interval);
  }, [selectedListId, isHa, loadHaItems]);

  // Split items
  const uncheckedItems = useMemo(
    () => items.filter(i => i.status === 'needs_action'),
    [items],
  );
  const checkedItems = useMemo(
    () => items.filter(i => i.status === 'completed'),
    [items],
  );

  // Add item
  const handleAdd = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || submitting || !selectedList) return;

    setSubmitting(true);
    try {
      if (isGrocy) {
        await grocy.addItem(trimmed);
      } else if (isLocal) {
        localTasks.addTask(selectedListId, trimmed);
      } else {
        await anylistRef.current.addItem(selectedListId, trimmed);
        setHaItems(prev => [...prev, { uid: `temp-${Date.now()}`, summary: trimmed, status: 'needs_action' }]);
        setTimeout(() => loadHaItems(selectedListId), 500);
      }
      setInputValue('');
    } catch (err) {
      console.warn('GroceryView: Failed to add item', err);
    } finally {
      setSubmitting(false);
      inputRef.current?.focus();
    }
  }, [inputValue, submitting, selectedListId, selectedList, isGrocy, grocy, isLocal, localTasks, loadHaItems]);

  // Toggle item
  const handleToggle = useCallback(async (item: TodoItem) => {
    if (isGrocy) {
      const current = grocy.list?.items.find((entry) => entry.id === item.uid);
      if (current?.checked) await grocy.uncheckItem(item.uid);
      else await grocy.checkItem(item.uid);
      return;
    }

    if (isLocal) {
      localTasks.toggleTask(item.uid);
      return;
    }

    const newStatus = item.status === 'needs_action' ? 'completed' : 'needs_action';
    setHaItems(prev => prev.map(i =>
      i.uid === item.uid ? { ...i, status: newStatus } : i
    ));

    try {
      if (newStatus === 'completed') {
        await anylistRef.current.checkItem(selectedListId, item.summary);
      } else {
        await anylistRef.current.uncheckItem(selectedListId, item.summary);
      }
      setTimeout(() => loadHaItems(selectedListId), 500);
    } catch (err) {
      console.warn('GroceryView: Failed to toggle item', err);
      setHaItems(prev => prev.map(i =>
        i.uid === item.uid ? { ...i, status: item.status } : i
      ));
    }
  }, [isGrocy, grocy, isLocal, selectedListId, localTasks, loadHaItems]);

  // Delete local item (long-press or swipe equivalent)
  const handleDelete = useCallback((item: TodoItem) => {
    if (isLocal) {
      localTasks.removeTask(item.uid);
    }
  }, [isLocal, localTasks]);

  return (
    <div className="grocery-view" data-grocery-view>
      {/* List selector */}
      <div className="grocery-view-header">
        <div className="grocery-view-selector">
          <select
            className="grocery-view-select"
            value={selectedList?.id ?? ''}
            onChange={(e) => setSelectedListId(e.target.value)}
          >
            {waitingForDefault ? (
              <option value="" disabled>{t('grocery.loadingItems')}</option>
            ) : allLists.length === 0 && (
              <option value="">{t('grocery.noListsAvailable')}</option>
            )}
            {allLists.map(list => (
              <option key={list.id} value={list.id}>
                {list.source === 'ha' ? t('grocery.haList', { name: list.name }) : list.name}
              </option>
            ))}
          </select>
          <ChevronDown size={16} className="grocery-view-select-icon" />
        </div>
      </div>

      {/* Quick-add input */}
      <form className="grocery-view-add" onSubmit={handleAdd}>
        <input
          ref={inputRef}
          type="text"
          className="grocery-view-input"
          placeholder={t('grocery.addItemPlaceholder')}
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          disabled={submitting || !selectedList}
        />
        <button
          type="submit"
          className="grocery-view-add-btn"
          disabled={!inputValue.trim() || submitting || !selectedList}
          aria-label={t('grocery.addItem')}
        >
          <Plus size={20} />
        </button>
      </form>

      {/* Items list */}
      <div className="grocery-view-list">
        {loading && items.length === 0 ? (
          <div className="grocery-view-loading">{t('grocery.loadingItems')}</div>
        ) : items.length === 0 && !loading ? (
          <div className="grocery-view-empty">
            <div className="grocery-view-empty-icon">
              <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
                <rect x="12" y="16" width="40" height="40" rx="8" stroke="var(--border)" strokeWidth="2" fill="none" />
                <path d="M24 32h16M24 40h10" stroke="var(--border)" strokeWidth="2" strokeLinecap="round" />
                <circle cx="20" cy="32" r="2" fill="var(--border)" />
                <circle cx="20" cy="40" r="2" fill="var(--border)" />
              </svg>
            </div>
            <p>{t('grocery.empty')}</p>
          </div>
        ) : (
          <>
            {/* Unchecked items */}
            {uncheckedItems.length > 0 && (
              <div className="grocery-view-section">
                <div className="grocery-view-section-header">
                  {t('grocery.items', { count: uncheckedItems.length })}
                </div>
                {uncheckedItems.map(item => (
                  <div key={item.uid} className="grocery-view-item-row">
                    <button
                      type="button"
                      className="grocery-view-item"
                      onClick={() => handleToggle(item)}
                    >
                      <span className="grocery-view-checkbox" />
                      <span className="grocery-view-item-name">{item.summary}</span>
                    </button>
                    {isLocal && (
                      <button
                        type="button"
                        className="grocery-view-delete"
                        onClick={() => handleDelete(item)}
                        aria-label={t('grocery.deleteItem')}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Completed items */}
            {checkedItems.length > 0 && (
              <div className="grocery-view-section">
                <button
                  type="button"
                  className="grocery-view-section-header grocery-view-section-header--toggle"
                  onClick={() => setCompletedCollapsed(prev => !prev)}
                >
                  {completedCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                  {t('grocery.completed', { count: checkedItems.length })}
                </button>
                {!completedCollapsed && checkedItems.map(item => (
                  <div key={item.uid} className="grocery-view-item-row">
                    <button
                      type="button"
                      className="grocery-view-item grocery-view-item--checked"
                      onClick={() => handleToggle(item)}
                    >
                      <span className="grocery-view-checkbox grocery-view-checkbox--checked">
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                          <path
                            d="M2.5 7L5.5 10L11.5 4"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                      <span className="grocery-view-item-name">{item.summary}</span>
                    </button>
                    {isLocal && (
                      <button
                        type="button"
                        className="grocery-view-delete"
                        onClick={() => handleDelete(item)}
                        aria-label={t('grocery.deleteItem')}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
