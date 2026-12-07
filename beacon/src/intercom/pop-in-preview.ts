/**
 * Receiving-side Pop In preview.
 *
 * The blur is applied on the video element before `srcObject` is assigned, so
 * the first decoded frame cannot paint clear. The callee keeps that blur for
 * about three seconds and can hang up the whole time.
 */

export const POP_IN_PREVIEW_MS = 3000;

export interface RemotePreviewElement {
  classList: { toggle(name: string, force?: boolean): boolean };
  style: { filter: string; transform: string };
  srcObject: MediaProvider | null;
}

/** Set the blur, then attach the stream. Never attach a clear frame first. */
export function presentRemotePreview(
  video: RemotePreviewElement,
  stream: MediaStream | null,
  blurred: boolean,
): void {
  video.classList.toggle('intercom-preview-blur', blurred);
  if (blurred) {
    video.style.filter = 'blur(40px)';
    video.style.transform = 'scale(1.15)';
  } else {
    video.style.filter = '';
    video.style.transform = '';
  }
  video.srcObject = stream;
}

export function cameraIsLive(stream: MediaStream | null, cameraEnabled: boolean): boolean {
  if (!cameraEnabled || !stream) return false;
  return stream.getVideoTracks().some((track) => track.enabled && track.readyState !== 'ended');
}

/** Two short tones. No audio file. A failure still leaves the preview running. */
export function playPopInChime(): void {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const start = ctx.currentTime;
    [880, 1174].forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const at = start + index * 0.18;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.08, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.24);
    });
    window.setTimeout(() => {
      void ctx.close();
    }, 800);
  } catch {
    /* The preview still runs when the chime cannot play. */
  }
}
