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
const CLOSED = { allowPopIn: false, cameraEnabled: false, kid: false, showCallButton: true };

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

describe('intercom screen settings HTTP', () => {
  it('requires a device session and does not let an access token read or write a screen', async () => {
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
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ allowPopIn: true })),
      token,
      ctx(store, { ok: true, via: 'session', session: { id: TOKEN, kind: 'token' } }, '/beacon-api/intercom/settings'),
    );
    expect(token.status).toBe(403);
    expect(token.body).toEqual({ error: 'device_session_required' });
    expect(store.screen(B)).toEqual(CLOSED);

    const probe = response();
    await handleIntercomApi(
      request('GET', `/beacon-api/intercom/config?deviceId=${B}`),
      probe,
      ctx(store, { ok: true, via: 'session', session: { id: TOKEN, kind: 'token' } }, `/beacon-api/intercom/config?deviceId=${B}`),
    );
    expect(probe.status).toBe(403);
  });

  it('lets a screen change its own Pop In and camera, and not its own kid role', async () => {
    const store = await policy();
    const device = { ok: true, via: 'session', session: { id: B, kind: 'device' } };
    const read = response();
    await handleIntercomApi(
      request('GET', '/beacon-api/intercom/config'),
      read,
      ctx(store, device, '/beacon-api/intercom/config'),
    );
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({
      deviceId: B,
      stunUrls: ['stun:stun.example:19302'],
      screen: CLOSED,
      canEditOthers: true,
    });
    expect(JSON.stringify(read.body)).not.toContain('turn:');

    const other = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: A, allowPopIn: true })),
      other,
      ctx(store, device, '/beacon-api/intercom/settings'),
    );
    expect(other.status).toBe(403);
    expect(other.body).toEqual({ error: 'forbidden' });
    expect(store.screen(A).allowPopIn).toBe(false);

    const selfKid = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ kid: false })),
      selfKid,
      ctx(store, device, '/beacon-api/intercom/settings'),
    );
    expect(selfKid.status).toBe(403);
    expect(store.screen(B).kid).toBe(false);

    const saved = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ allowPopIn: true, cameraEnabled: true })),
      saved,
      ctx(store, device, '/beacon-api/intercom/settings'),
    );
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({
      ok: true,
      deviceId: B,
      screen: { allowPopIn: true, cameraEnabled: true, kid: false, showCallButton: true },
    });
  });

  it('lets ingress mark a kid screen and refuses a kid screen from editing anyone else', async () => {
    const store = await policy();
    await store.update(B, { kid: true, allowPopIn: true, cameraEnabled: true });
    const kid = { ok: true, via: 'session', session: { id: B, kind: 'device' } };
    const blocked = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: A, allowPopIn: true })),
      blocked,
      ctx(store, kid, '/beacon-api/intercom/settings'),
    );
    expect(blocked.status).toBe(403);
    expect(store.screen(A).allowPopIn).toBe(false);

    const peek = response();
    await handleIntercomApi(
      request('GET', `/beacon-api/intercom/config?deviceId=${A}`),
      peek,
      ctx(store, kid, `/beacon-api/intercom/config?deviceId=${A}`),
    );
    expect(peek.status).toBe(403);

    const clearOwn = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ kid: false })),
      clearOwn,
      ctx(store, kid, '/beacon-api/intercom/settings'),
    );
    expect(clearOwn.status).toBe(403);
    expect(store.screen(B).kid).toBe(true);

    const ingress = { ok: true, via: 'ingress', session: null };
    const missing = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: 'c'.repeat(32), kid: true })),
      missing,
      ctx(store, ingress, '/beacon-api/intercom/settings'),
    );
    expect(missing.status).toBe(404);

    const marked = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: A, kid: true })),
      marked,
      ctx(store, ingress, '/beacon-api/intercom/settings'),
    );
    expect(marked.status).toBe(200);
    expect(store.screen(A).kid).toBe(true);

    const read = response();
    await handleIntercomApi(
      request('GET', `/beacon-api/intercom/config?deviceId=${A}`),
      read,
      ctx(store, ingress, `/beacon-api/intercom/config?deviceId=${A}`),
    );
    expect(read.body).toMatchObject({
      deviceId: A,
      canEditOthers: true,
      screen: { kid: true, allowPopIn: false, cameraEnabled: false },
    });
  });

  it('lets only that screen turn Allow Pop In and the camera on', async () => {
    const store = await policy();
    await store.update(A, { allowPopIn: true, cameraEnabled: true });
    const den = { ok: true, via: 'session', session: { id: B, kind: 'device' } };
    const ingress = { ok: true, via: 'ingress', session: null };

    const remotePopIn = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: A, allowPopIn: true })),
      remotePopIn,
      ctx(store, den, '/beacon-api/intercom/settings'),
    );
    expect(remotePopIn.status).toBe(403);
    expect(remotePopIn.body).toEqual({ error: 'forbidden' });

    const remoteCamera = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: A, cameraEnabled: true })),
      remoteCamera,
      ctx(store, den, '/beacon-api/intercom/settings'),
    );
    expect(remoteCamera.status).toBe(403);
    expect(store.screen(A)).toMatchObject({ allowPopIn: true, cameraEnabled: true });

    const ingressPopIn = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: A, allowPopIn: true })),
      ingressPopIn,
      ctx(store, ingress, '/beacon-api/intercom/settings'),
    );
    expect(ingressPopIn.status).toBe(403);

    const ingressCamera = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: A, cameraEnabled: true, kid: true })),
      ingressCamera,
      ctx(store, ingress, '/beacon-api/intercom/settings'),
    );
    expect(ingressCamera.status).toBe(403);
    expect(store.screen(A).kid).toBe(false);

    const remoteOff = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: A, allowPopIn: false, cameraEnabled: false })),
      remoteOff,
      ctx(store, den, '/beacon-api/intercom/settings'),
    );
    expect(remoteOff.status).toBe(200);
    expect(remoteOff.body).toMatchObject({
      deviceId: A,
      screen: { allowPopIn: false, cameraEnabled: false, kid: false },
    });

    const ingressKid = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: A, kid: true })),
      ingressKid,
      ctx(store, ingress, '/beacon-api/intercom/settings'),
    );
    expect(ingressKid.status).toBe(200);
    expect(store.screen(A).kid).toBe(true);

    const self = { ok: true, via: 'session', session: { id: A, kind: 'device' } };
    const selfOn = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ allowPopIn: true, cameraEnabled: true })),
      selfOn,
      ctx(store, self, '/beacon-api/intercom/settings'),
    );
    expect(selfOn.status).toBe(200);
    expect(selfOn.body).toMatchObject({
      deviceId: A,
      screen: { allowPopIn: true, cameraEnabled: true, kid: true },
    });
  });

  it('lets this screen or another screen hide and show the Call button', async () => {
    const store = await policy();
    const self = { ok: true, via: 'session', session: { id: B, kind: 'device' } };
    const hidden = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ showCallButton: false })),
      hidden,
      ctx(store, self, '/beacon-api/intercom/settings'),
    );
    expect(hidden.status).toBe(200);
    expect(hidden.body).toMatchObject({
      deviceId: B,
      screen: { showCallButton: false, allowPopIn: false, cameraEnabled: false, kid: false },
    });

    const other = { ok: true, via: 'session', session: { id: A, kind: 'device' } };
    const shown = response();
    await handleIntercomApi(
      request('PUT', '/beacon-api/intercom/settings', JSON.stringify({ deviceId: B, showCallButton: true })),
      shown,
      ctx(store, other, '/beacon-api/intercom/settings'),
    );
    expect(shown.status).toBe(200);
    expect(store.screen(B)).toEqual(CLOSED);
  });
});
