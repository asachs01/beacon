import { describe, expect, it, vi } from 'vitest';
import {
  cameraIsLive,
  openOutgoingPreview,
  POP_IN_BLUR,
  POP_IN_PREVIEW_MS,
  type PreviewContext,
  type PreviewEnvironment,
} from './pop-in-preview';

function track(label: string) {
  return {
    kind: 'video' as const,
    label,
    enabled: true,
    readyState: 'live' as const,
    stop: vi.fn(),
  } as unknown as MediaStreamTrack;
}

function environment(options: {
  filter?: boolean;
  capture?: MediaStreamTrack | null;
  throwCapture?: boolean;
}): { env: PreviewEnvironment; order: string[]; filter: { value: string } } {
  const order: string[] = [];
  const filter = {
    _value: '',
    set value(next: string) {
      order.push(`filter:${next}`);
      this._value = next;
    },
    get value() {
      return this._value;
    },
  };
  const env: PreviewEnvironment = {
    createCanvas() {
      return {
        width: 0,
        height: 0,
        getContext() {
          if (options.filter === false) return { drawImage() {} } as PreviewContext;
          return {
            set filter(next: string) {
              filter.value = next;
            },
            get filter() {
              return filter.value;
            },
            drawImage() {
              order.push('draw');
            },
          };
        },
        captureStream: options.throwCapture ? undefined : () => {
          order.push('capture');
          const captured = options.capture === undefined ? track('canvas') : options.capture;
          return {
            getVideoTracks: () => (captured ? [captured] : []),
          } as MediaStream;
        },
      };
    },
    createVideo() {
      return {
        srcObject: null,
        muted: false,
        playsInline: false,
        videoWidth: 320,
        videoHeight: 240,
        play: async () => {},
      };
    },
    createStream(tracks) {
      return { getVideoTracks: () => tracks } as unknown as MediaStream;
    },
    requestFrame() {
      order.push('frame');
    },
  };
  return { env, order, filter };
}

describe('outgoing Pop In preview', () => {
  it('draws the camera through a blurred canvas before capturing the outgoing track', () => {
    const camera = track('camera');
    const canvasTrack = track('canvas');
    const { env, order } = environment({ capture: canvasTrack });
    const preview = openOutgoingPreview(camera, env);
    expect(POP_IN_PREVIEW_MS).toBe(3000);
    expect(preview.mode).toBe('canvas');
    expect(preview.track).toBe(canvasTrack);
    expect(preview.track).not.toBe(camera);
    expect(camera.enabled).toBe(true);
    expect(order.indexOf(`filter:${POP_IN_BLUR}`)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('draw')).toBeGreaterThan(order.indexOf(`filter:${POP_IN_BLUR}`));
    expect(order.indexOf('capture')).toBeGreaterThan(order.indexOf('draw'));
  });

  it('disables the camera track when canvas blur is unavailable', () => {
    const missing = track('camera');
    const noFilter = openOutgoingPreview(missing, environment({ filter: false }).env);
    expect(noFilter.mode).toBe('disabled');
    expect(noFilter.track).toBe(missing);
    expect(missing.enabled).toBe(false);

    const noCapture = track('camera');
    const failed = openOutgoingPreview(noCapture, environment({ capture: null, throwCapture: true }).env);
    expect(failed.mode).toBe('disabled');
    expect(noCapture.enabled).toBe(false);
  });

  it('treats the camera as live only while a video track is transmitting', () => {
    const live = {
      getVideoTracks: () => [{ enabled: true, readyState: 'live' }],
    } as unknown as MediaStream;
    const ended = {
      getVideoTracks: () => [{ enabled: true, readyState: 'ended' }],
    } as unknown as MediaStream;
    expect(cameraIsLive(live, true)).toBe(true);
    expect(cameraIsLive(live, false)).toBe(false);
    expect(cameraIsLive(ended, true)).toBe(false);
    expect(cameraIsLive(null, true)).toBe(false);
  });
});
