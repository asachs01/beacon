import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPopInPolicy, POLICY_FILE } from '../../lib/intercom-policy.cjs';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const C = 'c'.repeat(32);

describe('intercom pop-in allow-list', () => {
  it('is empty by default, so Pop In is denied', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect(policy.allows(A, B)).toBe(false);
    expect(policy.allowFrom(B)).toEqual([]);
  });

  it('saves only device ids and forgets a revoked device everywhere', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect(await policy.setAllowFrom(B, [A, A, C])).toEqual({ ok: true, allowFrom: [A, C] });
    expect(policy.allows(A, B)).toBe(true);
    expect(policy.allows(C, B)).toBe(true);
    expect(policy.allows(B, A)).toBe(false);

    const raw = await readFile(join(dir, POLICY_FILE), 'utf8');
    expect(raw).toContain(A);
    expect(raw).not.toContain('sdp');
    expect(raw).not.toContain('candidate');

    const again = createPopInPolicy({ dataDir: dir });
    await again.load();
    expect(again.allowFrom(B)).toEqual([A, C]);

    await again.forget(A);
    expect(again.allows(A, B)).toBe(false);
    expect(again.allowFrom(B)).toEqual([C]);
    await again.forget(B);
    expect(again.allowFrom(B)).toEqual([]);
  });

  it('rejects a list that names the device itself or an id that is not a device id', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect((await policy.setAllowFrom(B, [B])).ok).toBe(false);
    expect((await policy.setAllowFrom(B, ['kitchen'])).ok).toBe(false);
    expect((await policy.setAllowFrom('nope', [A])).ok).toBe(false);
    expect(policy.allows(A, B)).toBe(false);
  });

  it('fails closed when the file is unreadable', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    await writeFile(join(dir, POLICY_FILE), '{');
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect(policy.allows(A, B)).toBe(false);
    expect(policy.allowFrom(B)).toEqual([]);
  });
});
