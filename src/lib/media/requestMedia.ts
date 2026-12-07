/**
 * Ask the platform for a camera and/or microphone.
 *
 * On the Beacon Android app, calling this is what raises the system
 * permission prompt. Nothing in the UI calls it yet, so launch does not
 * ask for camera or microphone access. The caller owns the returned stream
 * and is responsible for stopping its tracks.
 */

export type MediaAccessErrorCode = 'denied' | 'unavailable' | 'unsupported';

export class MediaAccessError extends Error {
  readonly code: MediaAccessErrorCode;
  readonly cause?: unknown;

  constructor(code: MediaAccessErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'MediaAccessError';
    this.code = code;
    this.cause = cause;
  }
}

type MediaKind = 'both' | 'video' | 'audio' | 'either';

function mediaKind(constraints: MediaStreamConstraints): MediaKind {
  const audio = Boolean(constraints?.audio);
  const video = Boolean(constraints?.video);
  if (audio && video) return 'both';
  if (video) return 'video';
  if (audio) return 'audio';
  return 'either';
}

function deviceLabel(kind: MediaKind): string {
  switch (kind) {
    case 'both':
      return 'Camera and microphone';
    case 'video':
      return 'Camera';
    case 'audio':
      return 'Microphone';
    default:
      return 'Camera or microphone';
  }
}

function errorName(error: unknown): string {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) return error.name;
  if (error instanceof Error) return error.name;
  return '';
}

function unavailableMessage(kind: MediaKind, name: string): string {
  const label = deviceLabel(kind);
  switch (name) {
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      if (kind === 'video') return 'No camera was found.';
      if (kind === 'audio') return 'No microphone was found.';
      return 'No camera or microphone was found.';
    case 'NotReadableError':
    case 'TrackStartError':
      if (kind === 'both') {
        return 'Camera and microphone could not be opened. They may be in use, or a hardware shutter may be closed.';
      }
      return `${label} could not be opened. It may be in use, or a hardware shutter may be closed.`;
    case 'OverconstrainedError':
      return `${label} cannot meet the requested settings.`;
    case 'AbortError':
      return `${label} access was interrupted.`;
    case 'TypeError':
      return `${label} request was invalid.`;
    default:
      if (kind === 'both') return 'Camera and microphone are unavailable.';
      return `${label} is unavailable.`;
  }
}

function toMediaAccessError(constraints: MediaStreamConstraints, error: unknown): MediaAccessError {
  const kind = mediaKind(constraints);
  const name = errorName(error);
  const label = deviceLabel(kind);

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return new MediaAccessError('denied', `${label} permission was denied.`, error);
  }
  if (name === 'SecurityError') {
    return new MediaAccessError('denied', `${label} access is blocked for this page.`, error);
  }
  return new MediaAccessError('unavailable', unavailableMessage(kind, name), error);
}

export async function requestMedia(constraints: MediaStreamConstraints): Promise<MediaStream> {
  const mediaDevices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
  if (mediaDevices == null || typeof mediaDevices.getUserMedia !== 'function') {
    throw new MediaAccessError(
      'unsupported',
      'This device does not expose a camera or microphone to the app.',
    );
  }

  try {
    return await mediaDevices.getUserMedia(constraints);
  } catch (error) {
    throw toMediaAccessError(constraints, error);
  }
}
