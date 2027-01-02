import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import {
  haMediaUpstreamPath,
  isMediaSourceId,
  listMediaFolder,
  openHaWsSession,
  toClientPhoto,
} from '../../lib/ha-media-photos.cjs';

type Command = { type: string; media_content_id: string };

function fakeHa(children: unknown[], resolveFor: (id: string) => unknown) {
  return vi.fn(async (command: Command) => {
    if (command.type === 'media_source/browse_media') return { children };
    if (command.type === 'media_source/resolve_media') {
      const result = resolveFor(command.media_content_id);
      if (result instanceof Error) throw result;
      return result;
    }
    throw new Error(`unexpected ${command.type}`);
  });
}

describe('listMediaFolder (#174)', () => {
  const children = [
    { media_content_id: 'media-source://media_source/local/Pictures/a.jpg', title: 'a', media_content_type: 'image/jpeg', media_class: 'image', can_play: true },
    { media_content_id: 'media-source://media_source/local/Pictures/b.png', title: 'b', media_content_type: 'image/png' },
    { media_content_id: 'media-source://media_source/local/Pictures/c.mp4', title: 'c', media_content_type: 'video/mp4' },
    { media_content_id: 'media-source://media_source/local/Pictures/2024', title: '2024', media_content_type: 'directory', can_expand: true },
  ];

  it('browses over the WebSocket command, not REST', async () => {
    const send = fakeHa(children, () => ({ url: '/media/local/x.jpg?authSig=s', mime_type: 'image/jpeg' }));
    await listMediaFolder(send, 'media-source://media_source/local/Pictures', { resolve: false });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      type: 'media_source/browse_media',
      media_content_id: 'media-source://media_source/local/Pictures',
    });
  });

  it('returns folders only when resolve is off', async () => {
    const send = fakeHa(children, () => null);
    const result = await listMediaFolder(send, '', {});
    expect(result.photos).toEqual([]);
    expect(result.children.map((c: { title: string }) => c.title)).toEqual(['2024']);
  });

  it('resolves each image and keeps the signed URL as-is through ingress', async () => {
    const send = fakeHa(children, (id) => {
      if (id.endsWith('b.png')) return new Error('resolve_media_failed');
      return { url: '/media/local/Pictures/a.jpg?authSig=sig', mime_type: 'image/jpeg' };
    });
    const result = await listMediaFolder(send, 'media-source://media_source/local/Pictures', {
      resolve: true,
      viaHomeAssistant: true,
    });
    expect(send.mock.calls.filter(([c]) => c.type === 'media_source/resolve_media')).toHaveLength(2);
    expect(result.photos).toEqual([
      { url: '/media/local/Pictures/a.jpg?authSig=sig', caption: 'a', via: 'home-assistant' },
    ]);
  });

  it('routes signed URLs through Beacon outside ingress', async () => {
    const send = fakeHa(children.slice(0, 1), () => ({ url: '/media/local/Pictures/a.jpg?authSig=sig', mime_type: 'image/jpeg' }));
    const result = await listMediaFolder(send, 'media-source://media_source/local/Pictures', { resolve: true });
    expect(result.photos[0]).toEqual({
      url: '/beacon-api/ha-media/media/local/Pictures/a.jpg?authSig=sig',
      caption: 'a',
      via: 'beacon',
    });
  });

  it('drops resolved items that are not images', async () => {
    const send = fakeHa(children.slice(0, 1), () => ({ url: '/api/hls/x/master.m3u8', mime_type: 'application/x-mpegURL' }));
    const result = await listMediaFolder(send, 'media-source://camera/camera.door', { resolve: true });
    expect(result.photos).toEqual([]);
  });

  it('propagates a failed browse so the caller can report it', async () => {
    const send = vi.fn(async () => { throw Object.assign(new Error('Unknown source directory.'), { code: 'browse_media_failed' }); });
    await expect(listMediaFolder(send, 'media-source://media_source/nope', { resolve: true })).rejects.toThrow('Unknown source directory.');
  });

  it('treats Immich can_expand image nodes as folders, not photos (#355)', async () => {
    const immichChildren = [
      {
        media_content_id: 'media-source://immich/cbb4c827-25ab-4d10-9706-9f9580c61545',
        title: 'Family',
        media_class: 'directory',
        media_content_type: 'image',
        can_expand: true,
        can_play: false,
      },
      {
        media_content_id: 'media-source://immich/cbb4c827-25ab-4d10-9706-9f9580c61545|albums|918064d2-348e-4818-8c66-cd964ec828d6|asset-1',
        title: 'Beach',
        media_class: 'image',
        media_content_type: 'image',
        can_expand: false,
        can_play: true,
      },
    ];
    const send = fakeHa(immichChildren, (id) => ({
      url: `/immich/thumb/${id.split('|').pop()}.jpg`,
      mime_type: 'image/jpeg',
    }));

    const browsed = await listMediaFolder(send, 'media-source://immich', { resolve: false });
    expect(browsed.children.map((c: { title: string }) => c.title)).toEqual(['Family']);
    expect(browsed.photos).toEqual([]);

    const resolved = await listMediaFolder(
      send,
      'media-source://immich/cbb4c827-25ab-4d10-9706-9f9580c61545|albums|918064d2-348e-4818-8c66-cd964ec828d6',
      { resolve: true, viaHomeAssistant: true },
    );
    expect(resolved.children.map((c: { title: string }) => c.title)).toEqual(['Family']);
    expect(send.mock.calls.filter(([c]) => c.type === 'media_source/resolve_media')).toHaveLength(1);
    expect(resolved.photos).toEqual([
      { url: '/immich/thumb/asset-1.jpg', caption: 'Beach', via: 'home-assistant' },
    ]);
  });

  it('keeps nested local media directories browsable alongside Immich-shaped nodes', async () => {
    const mixed = [
      { media_content_id: 'media-source://media_source/local/Pictures/2024', title: '2024', media_content_type: 'directory', can_expand: true },
      {
        media_content_id: 'media-source://immich/user|albums',
        title: 'albums',
        media_class: 'directory',
        media_content_type: 'image',
        can_expand: true,
      },
      {
        media_content_id: 'media-source://media_source/local/Pictures/shot.jpg',
        title: 'shot',
        media_content_type: 'image/jpeg',
        media_class: 'image',
        can_play: true,
      },
    ];
    const send = fakeHa(mixed, () => ({ url: '/media/local/Pictures/shot.jpg?authSig=s', mime_type: 'image/jpeg' }));
    const result = await listMediaFolder(send, 'media-source://media_source/local/Pictures', { resolve: true });
    expect(result.children.map((c: { title: string }) => c.title)).toEqual(['2024', 'albums']);
    expect(result.photos).toHaveLength(1);
    expect(result.photos[0].caption).toBe('shot');
  });
});

describe('media-source id and media path guards', () => {
  it('accepts only media-source ids or the root', () => {
    expect(isMediaSourceId('')).toBe(true);
    expect(isMediaSourceId('media-source://media_source/local/Pictures')).toBe(true);
    expect(isMediaSourceId('/media/Pictures')).toBe(false);
    expect(isMediaSourceId(42)).toBe(false);
    expect(isMediaSourceId(`media-source://${'a'.repeat(3000)}`)).toBe(false);
  });

  it('maps only signed /media/ paths upstream', () => {
    expect(haMediaUpstreamPath('/beacon-api/ha-media/media/local/Pictures/a%20b.jpg?authSig=abc.def'))
      .toBe('/media/local/Pictures/a%20b.jpg?authSig=abc.def');
    expect(haMediaUpstreamPath('/beacon-api/ha-media/media/local/a.jpg')).toBeNull();
    expect(haMediaUpstreamPath('/beacon-api/ha-media/api/config?authSig=x')).toBeNull();
    expect(haMediaUpstreamPath('/beacon-api/ha-media/media/local/%2e%2e/secrets.yaml?authSig=x')).toBeNull();
    expect(haMediaUpstreamPath('/beacon-api/ha-media/media/local/a.jpg?authSig=x&redirect=1')).toBeNull();
  });

  it('keeps absolute URLs and rejects odd relative ones', () => {
    expect(toClientPhoto('https://immich.local/p.jpg', 'p', false)).toEqual({ url: 'https://immich.local/p.jpg', caption: 'p', via: 'absolute' });
    expect(toClientPhoto('javascript:alert(1)', 'x', false)).toBeNull();
    expect(toClientPhoto('/api/immich/p.jpg', 'x', false)).toBeNull();
  });
});

class FakeSocket extends EventEmitter {
  sent: Array<Record<string, unknown>> = [];
  closed = false;
  send(raw: string) {
    const msg = JSON.parse(raw);
    this.sent.push(msg);
    if (msg.type === 'auth') {
      queueMicrotask(() => this.emit('message', Buffer.from(JSON.stringify({ type: 'auth_ok' }))));
      return;
    }
    queueMicrotask(() => this.emit('message', Buffer.from(JSON.stringify({
      id: msg.id, type: 'result', success: true, result: { echo: msg.type },
    }))));
  }
  close() { this.closed = true; }
}

describe('openHaWsSession', () => {
  it('authenticates once and runs several commands on one connection', async () => {
    const sockets: FakeSocket[] = [];
    const Impl = vi.fn(function Impl() {
      const s = new FakeSocket();
      sockets.push(s);
      queueMicrotask(() => s.emit('message', Buffer.from(JSON.stringify({ type: 'auth_required' }))));
      return s;
    });
    const session = await openHaWsSession({ url: 'ws://ha/api/websocket', token: 't', WebSocketImpl: Impl });
    const [a, b] = await Promise.all([
      session.send({ type: 'media_source/browse_media' }),
      session.send({ type: 'media_source/resolve_media' }),
    ]);
    session.close();
    expect(Impl).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ echo: 'media_source/browse_media' });
    expect(b).toEqual({ echo: 'media_source/resolve_media' });
    expect(sockets[0].sent[0]).toEqual({ type: 'auth', access_token: 't' });
    expect(new Set(sockets[0].sent.slice(1).map((m) => m.id)).size).toBe(2);
    expect(sockets[0].closed).toBe(true);
  });

  it('rejects without a token the same way as without a URL', async () => {
    await expect(openHaWsSession({ url: 'ws://ha', token: '', WebSocketImpl: vi.fn() })).rejects.toMatchObject({
      message: 'Home Assistant is not connected to Beacon yet.',
      code: 'ha_not_configured',
    });
    await expect(openHaWsSession({ url: '', token: 't', WebSocketImpl: vi.fn() })).rejects.toMatchObject({
      code: 'ha_not_configured',
    });
  });
});
