import { describe, expect, it } from 'vitest';
import { cameraIsLive, POP_IN_PREVIEW_MS, presentRemotePreview } from './pop-in-preview';

describe('Pop In preview', () => {
  it('blurs the receiving video element before any frame is attached', () => {
    const order: string[] = [];
    const video = {
      classList: {
        toggle(name: string, force?: boolean) {
          order.push(`class:${name}:${force}`);
          return true;
        },
      },
      style: {
        _filter: '',
        _transform: '',
        set filter(value: string) {
          order.push(`filter:${value}`);
          this._filter = value;
        },
        get filter() {
          return this._filter;
        },
        set transform(value: string) {
          order.push(`transform:${value}`);
          this._transform = value;
        },
        get transform() {
          return this._transform;
        },
      },
      set srcObject(value: MediaStream | null) {
        order.push(value ? 'src' : 'src-clear');
        this._src = value;
      },
      get srcObject() {
        return this._src ?? null;
      },
      _src: null as MediaStream | null,
    };
    const stream = { id: 'remote' } as MediaStream;
    presentRemotePreview(video, stream, true);
    expect(POP_IN_PREVIEW_MS).toBe(3000);
    expect(order).toEqual([
      'class:intercom-preview-blur:true',
      'filter:blur(40px)',
      'transform:scale(1.15)',
      'src',
    ]);
    expect(video.style.filter).toBe('blur(40px)');
    expect(video.srcObject).toBe(stream);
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
