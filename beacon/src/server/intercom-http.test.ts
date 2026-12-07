import { Readable } from 'node:stream';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleIntercomApi } from '../../lib/intercom-http.cjs';
import { createPopInPolicy } from '../../lib/intercom-policy.cjs';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const TOKEN = 'd'.repeat(32);

function response() {
  return {
    status: 0,
    body: null as unknown,
    writeHead(status: number) {
      this.status = status;
    },
    end(payload: string) {
      this.body = JSON.parse(payload);
    },
  };
}

function request(method: string, url: string, body?: string) {
  const stream = Readable.from(body ? [Buffer.from(body)] : []);
  return Object.assign(stream, { method, url });
}

async function policy() {
  const dir = await mkdtemp(join(tmpdir(), 'beacon-intercom-http-'));
  const store = createPopInPolicy({ dataDir: dir });
  await store.load();
  return store;
}

function ctx(store: Awaited<ReturnType<typeof policy>>, auth: { ok: boolean; via?: string; session?: { id: string; kind: string } | null }, url: string) {
  return {
    pathname: url.split('?')[0],
    url,
    auth,
    stunUrls: ['turn:evil.example:3478', ' stun:stun.example:19302 ', 'stun:stun.example:19302'],
    policy: store,
    deviceExists: (id: string) => id === A || id === B,
  };
}

describe('intercom config HTTP', () => {
  it('requires a device session to read or write a Pop In allow-list', async () => {
    const store = await policy();
    const anon = response();
    await handleIntercomApi(
      request('GET', '/beacon-api/intercom/config'),
      anon,
      ctx(store, { ok: false }, '/beacon-api/intercom/config'),
    );
    expect(anon.status).toBe(401);
    expect(anon.body).toEqual({ error: 'pairing_required' });

    const token = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/pop-in', JSON.stringify({ allowFrom: [A] })),
      token,
      ctx(store, { ok: true, via: 'session', session: { id: TOKEN, kind: 'token' } }, '/beacon-api/intercom/pop-in'),
    );
    expect(token.status).toBe(403);
    expect(token.body).toEqual({ error: 'device_session_required' });
    expect(store.allowFrom(B)).toEqual([]);

    const probe = response();
    await handleIntercomApi(
      request('GET', `/beacon-api/intercom/config?deviceId=${B}`),
      probe,
      ctx(store, { ok: true, via: 'session', session: { id: TOKEN, kind: 'token' } }, `/beacon-api/intercom/config?deviceId=${B}`),
    );
    expect(probe.status).toBe(403);
  });

  it('lets a device edit only its own list and strips TURN URLs from the config', async () => {
    const store = await policy();
    const device = { ok: true, via: 'session', session: { id: B, kind: 'device' } };
    const own = response();
    await handleIntercomApi(
      request('GET', '/beacon-api/intercom/config'),
      own,
      ctx(store, device, '/beacon-api/intercom/config'),
    );
    expect(own.status).toBe(200);
    expect(own.body).toEqual({
      stunUrls: ['stun:stun.example:19302'],
      deviceId: B,
      popInAllowFrom: [],
    });

    const other = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/pop-in', JSON.stringify({ deviceId: A, allowFrom: [B] })),
      other,
      ctx(store, device, '/beacon-api/intercom/pop-in'),
    );
    expect(other.status).toBe(403);
    expect(other.body).toEqual({ error: 'forbidden' });
    expect(store.allows(B, A)).toBe(false);

    const saved = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/pop-in', JSON.stringify({ allowFrom: [A] })),
      saved,
      ctx(store, device, '/beacon-api/intercom/pop-in'),
    );
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ ok: true, deviceId: B, allowFrom: [A] });
    expect(store.allows(A, B)).toBe(true);
    expect(store.allows(B, B)).toBe(false);

    const cleared = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/pop-in', JSON.stringify({ allowFrom: [] })),
      cleared,
      ctx(store, device, '/beacon-api/intercom/pop-in'),
    );
    expect(cleared.status).toBe(200);
    expect(store.allows(A, B)).toBe(false);
  });

  it('lets ingress edit a paired device and refuses an unknown target', async () => {
    const store = await policy();
    const ingress = { ok: true, via: 'ingress', session: null };
    const missing = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/pop-in', JSON.stringify({ deviceId: 'c'.repeat(32), allowFrom: [A] })),
      missing,
      ctx(store, ingress, '/beacon-api/intercom/pop-in'),
    );
    expect(missing.status).toBe(404);

    const saved = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/pop-in', JSON.stringify({ deviceId: B, allowFrom: [A] })),
      saved,
      ctx(store, ingress, '/beacon-api/intercom/pop-in'),
    );
    expect(saved.status).toBe(200);
    expect(store.allows(A, B)).toBe(true);

    const read = response();
    await handleIntercomApi(
      request('GET', `/beacon-api/intercom/config?deviceId=${B}`),
      read,
      ctx(store, ingress, `/beacon-api/intercom/config?deviceId=${B}`),
    );
    expect(read.body).toMatchObject({ deviceId: B, popInAllowFrom: [A] });
  });
});
