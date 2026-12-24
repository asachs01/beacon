import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPopInPolicy, POLICY_FILE } from '../../lib/intercom-policy.cjs';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);

const CLOSED = { allowPopIn: false, cameraEnabled: true, kid: false, showCallButton: true };

describe('intercom per-screen settings', () => {
  it('defaults to Pop In off, camera on, and not a kid screen', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect(policy.screen(B)).toEqual(CLOSED);
    expect(policy.screen('not-a-device')).toEqual(CLOSED);
  });

  it('saves only the booleans that differ from the default and forgets a revoked device', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect(await policy.update(B, { allowPopIn: true, cameraEnabled: true, kid: true })).toEqual({
      ok: true,
      screen: { allowPopIn: true, cameraEnabled: true, kid: true, showCallButton: true },
    });
    expect(policy.screen(A)).toEqual(CLOSED);

    const raw = await readFile(join(dir, POLICY_FILE), 'utf8');
    expect(raw).toContain(B);
    expect(raw).not.toContain('sdp');
    expect(raw).not.toContain('candidate');
    expect(raw).not.toContain(A);

    const again = createPopInPolicy({ dataDir: dir });
    await again.load();
    expect(again.screen(B)).toEqual({ allowPopIn: true, cameraEnabled: true, kid: true, showCallButton: true });

    await again.forget(B);
    expect(again.screen(B)).toEqual(CLOSED);
  });

  it('ignores an old allow-list and a damaged file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    await writeFile(join(dir, POLICY_FILE), JSON.stringify({
      devices: { [B]: [A], [A]: { allowPopIn: 'yes', cameraEnabled: 1, kid: true } },
    }));
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect(policy.screen(B)).toEqual(CLOSED);
    expect(policy.screen(A).allowPopIn).toBe(false);
    expect(policy.screen(A).cameraEnabled).toBe(true);
    expect(policy.screen(A).kid).toBe(true);
    expect(policy.screen(A).showCallButton).toBe(true);

    await writeFile(join(dir, POLICY_FILE), '{');
    const broken = createPopInPolicy({ dataDir: dir });
    await broken.load();
    expect(broken.screen(A)).toEqual(CLOSED);
  });

  it('rejects a patch that is not booleans for a device id', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect((await policy.update('kitchen', { allowPopIn: true })).ok).toBe(false);
    expect((await policy.update(B, { allowPopIn: 'true' })).ok).toBe(false);
    expect((await policy.update(B, {})).ok).toBe(false);
    expect(policy.screen(B)).toEqual(CLOSED);
  });

  it('stores Show Call button only when a screen turns it off', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect(policy.screen(B).showCallButton).toBe(true);

    expect(await policy.update(B, { showCallButton: false })).toEqual({
      ok: true,
      screen: { ...CLOSED, showCallButton: false },
    });
    const raw = JSON.parse(await readFile(join(dir, POLICY_FILE), 'utf8'));
    expect(raw.devices[B]).toEqual({ allowPopIn: false, kid: false, showCallButton: false });

    const again = createPopInPolicy({ dataDir: dir });
    await again.load();
    expect(again.screen(B).showCallButton).toBe(false);
    expect(again.screen(A)).toEqual(CLOSED);

    await again.update(B, { showCallButton: true });
    expect(again.screen(B)).toEqual(CLOSED);
    const cleared = JSON.parse(await readFile(join(dir, POLICY_FILE), 'utf8'));
    expect(cleared.devices[B]).toBeUndefined();
  });

  it('stores cameraEnabled only when a screen turns the camera off', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-popin-'));
    const policy = createPopInPolicy({ dataDir: dir });
    await policy.load();
    expect(policy.screen(B).cameraEnabled).toBe(true);
    expect(policy.screen(B).allowPopIn).toBe(false);

    expect(await policy.update(B, { cameraEnabled: false })).toEqual({
      ok: true,
      screen: { ...CLOSED, cameraEnabled: false },
    });
    const raw = JSON.parse(await readFile(join(dir, POLICY_FILE), 'utf8'));
    expect(raw.devices[B]).toEqual({ allowPopIn: false, cameraEnabled: false, kid: false });

    const again = createPopInPolicy({ dataDir: dir });
    await again.load();
    expect(again.screen(B).cameraEnabled).toBe(false);
    expect(again.screen(A)).toEqual(CLOSED);

    await again.update(B, { cameraEnabled: true });
    expect(again.screen(B)).toEqual(CLOSED);
  });
});
