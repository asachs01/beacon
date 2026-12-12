import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./chore-bridge', () => ({
  publishChoreEvents: vi.fn(async () => {}),
  applyPrivilegeDecision: vi.fn(async () => {}),
}));

import { FamilyStore } from './family';
import { normalizeKidDisplayStyle } from '../types/family';

function seed(members: unknown[]) {
  localStorage.setItem('beacon_family_members', JSON.stringify(members));
}

function stored() {
  return JSON.parse(localStorage.getItem('beacon_family_members') ?? '[]') as Array<Record<string, unknown>>;
}

const ada = {
  id: 'ada',
  name: 'Ada',
  avatar: '👧',
  color: '#3b82f6',
  role: 'child' as const,
  pin: '1234',
};

describe('kid display style', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults a missing style to younger without writing until members are loaded', () => {
    seed([ada]);
    const store = new FamilyStore();
    const sync = store.getMembersSync();
    expect(sync[0].kidDisplayStyle).toBe('younger');
    expect(sync[0].pin).toBeUndefined();
    expect(sync[0].hasPin).toBe(true);
    expect(stored()[0].kidDisplayStyle).toBeUndefined();
    expect(stored()[0].pin).toBe('1234');
  });

  it('migrates stored members to younger and keeps other fields', async () => {
    seed([ada, { ...ada, id: 'ben', name: 'Ben', pin: undefined, kidDisplayStyle: 'older' }]);
    const store = new FamilyStore();
    const members = await store.getMembers();
    expect(members.map((member) => member.kidDisplayStyle)).toEqual(['younger', 'older']);
    expect(members[0].pin).toBeUndefined();
    expect(members[0].hasPin).toBe(true);
    expect(members[0].name).toBe('Ada');
    expect(stored()[0]).toMatchObject({ id: 'ada', name: 'Ada', color: '#3b82f6', pin: '1234', kidDisplayStyle: 'younger' });
    expect(stored()[1].kidDisplayStyle).toBe('older');

    const again = await store.getMembers();
    expect(again[0].kidDisplayStyle).toBe('younger');
    expect(stored()[0].pin).toBe('1234');
  });

  it('rewrites an invalid style to younger', async () => {
    seed([{ ...ada, kidDisplayStyle: 'teen' }]);
    const store = new FamilyStore();
    const members = await store.getMembers();
    expect(members[0].kidDisplayStyle).toBe('younger');
    expect(stored()[0].kidDisplayStyle).toBe('younger');
  });

  it('stores younger when a new member omits the style, and keeps older when set', async () => {
    const store = new FamilyStore();
    const created = await store.addMember({
      name: 'Sam',
      avatar: '🧒',
      color: '#22c55e',
      role: 'child',
    });
    expect(created.kidDisplayStyle).toBe('younger');
    expect(stored()[0].kidDisplayStyle).toBe('younger');

    const older = await store.addMember({
      name: 'Riley',
      avatar: '👧',
      color: '#f97316',
      role: 'child',
      kidDisplayStyle: 'older',
    });
    expect(older.kidDisplayStyle).toBe('older');
    expect(stored().map((member) => member.kidDisplayStyle)).toEqual(['younger', 'older']);
  });

  it('updates the style on the member record', async () => {
    seed([{ ...ada, kidDisplayStyle: 'younger' }]);
    const store = new FamilyStore();
    const updated = await store.updateMember('ada', { kidDisplayStyle: 'older' });
    expect(updated?.kidDisplayStyle).toBe('older');
    expect(stored()[0].kidDisplayStyle).toBe('older');
    expect(stored()[0].name).toBe('Ada');
  });

  it('normalizes unknown values to younger', () => {
    expect(normalizeKidDisplayStyle(undefined)).toBe('younger');
    expect(normalizeKidDisplayStyle(null)).toBe('younger');
    expect(normalizeKidDisplayStyle('teen')).toBe('younger');
    expect(normalizeKidDisplayStyle('older')).toBe('older');
    expect(normalizeKidDisplayStyle('younger')).toBe('younger');
  });
});
