import { afterEach, describe, expect, it, vi } from 'vitest';
import { MediaAccessError, requestMedia } from './requestMedia';

function domException(name: string, message = name): DOMException {
  return new DOMException(message, name);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubGetUserMedia(impl: (...args: unknown[]) => unknown) {
  const getUserMedia = vi.fn(impl);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  return getUserMedia;
}

describe('requestMedia', () => {
  it('returns the stream and forwards constraints', async () => {
    const stream = { id: 'local-call' } as MediaStream;
    const getUserMedia = stubGetUserMedia(async () => stream);
    const constraints: MediaStreamConstraints = {
      audio: { echoCancellation: true },
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    };

    await expect(requestMedia(constraints)).resolves.toBe(stream);
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledWith(constraints);
  });

  it('reports a denied camera and microphone permission', async () => {
    const cause = domException('NotAllowedError', 'Permission denied');
    stubGetUserMedia(async () => {
      throw cause;
    });

    const error = await requestMedia({ audio: true, video: true }).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(MediaAccessError);
    expect(error).toMatchObject({
      name: 'MediaAccessError',
      code: 'denied',
      message: 'Camera and microphone permission was denied.',
      cause,
    });
  });

  it('accepts the legacy permission-denied name', async () => {
    stubGetUserMedia(async () => {
      throw domException('PermissionDeniedError');
    });

    await expect(requestMedia({ video: true })).rejects.toMatchObject({
      code: 'denied',
      message: 'Camera permission was denied.',
    });
  });

  it('reports a page that is not allowed to ask', async () => {
    stubGetUserMedia(async () => {
      throw domException('SecurityError');
    });

    await expect(requestMedia({ audio: true })).rejects.toMatchObject({
      code: 'denied',
      message: 'Microphone access is blocked for this page.',
    });
  });

  it('reports a missing microphone', async () => {
    stubGetUserMedia(async () => {
      throw domException('NotFoundError');
    });

    await expect(requestMedia({ audio: true, video: false })).rejects.toMatchObject({
      code: 'unavailable',
      message: 'No microphone was found.',
    });
  });

  it('reports a missing camera', async () => {
    stubGetUserMedia(async () => {
      throw domException('DevicesNotFoundError');
    });

    await expect(requestMedia({ video: true })).rejects.toMatchObject({
      code: 'unavailable',
      message: 'No camera was found.',
    });
  });

  it('reports a camera that cannot be opened, including a closed shutter', async () => {
    stubGetUserMedia(async () => {
      throw domException('NotReadableError');
    });

    await expect(requestMedia({ video: { facingMode: 'user' } })).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Camera could not be opened. It may be in use, or a hardware shutter may be closed.',
    });
  });

  it('reports track start, overconstrained, abort, and invalid requests', async () => {
    stubGetUserMedia(async () => {
      throw domException('TrackStartError');
    });
    await expect(requestMedia({ audio: true, video: true })).rejects.toMatchObject({
      code: 'unavailable',
      message:
        'Camera and microphone could not be opened. They may be in use, or a hardware shutter may be closed.',
    });

    stubGetUserMedia(async () => {
      throw domException('OverconstrainedError');
    });
    await expect(requestMedia({ video: true })).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Camera cannot meet the requested settings.',
    });

    stubGetUserMedia(async () => {
      throw domException('AbortError');
    });
    await expect(requestMedia({ audio: true })).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Microphone access was interrupted.',
    });

    stubGetUserMedia(async () => {
      throw new TypeError('constraint');
    });
    await expect(requestMedia({})).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Camera or microphone request was invalid.',
    });
  });

  it('wraps an unknown failure as unavailable', async () => {
    stubGetUserMedia(async () => {
      throw new Error('hardware gone');
    });

    await expect(requestMedia({ audio: true, video: true })).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Camera and microphone are unavailable.',
    });
  });

  it('wraps a non-Error rejection', async () => {
    stubGetUserMedia(async () => {
      throw 'nope';
    });

    await expect(requestMedia({ video: true })).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Camera is unavailable.',
    });
  });

  it('reports an unsupported device without calling getUserMedia', async () => {
    vi.stubGlobal('navigator', {});

    await expect(requestMedia({ audio: true, video: true })).rejects.toMatchObject({
      code: 'unsupported',
      message: 'This device does not expose a camera or microphone to the app.',
    });

    vi.stubGlobal('navigator', { mediaDevices: {} });
    await expect(requestMedia({ audio: true })).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  it('reports unsupported when navigator itself is missing', async () => {
    vi.stubGlobal('navigator', undefined);

    await expect(requestMedia({ video: true })).rejects.toBeInstanceOf(MediaAccessError);
    await expect(requestMedia({ video: true })).rejects.toMatchObject({ code: 'unsupported' });
  });
});
