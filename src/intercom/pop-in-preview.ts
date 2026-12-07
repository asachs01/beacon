/**
 * Outgoing Pop In preview.
 *
 * The screen being popped into blurs its own camera before any frame leaves
 * the device. The blurred canvas track is what the peer sends. The real
 * camera track replaces it only after the preview. If a canvas blur cannot
 * be built, the camera track stays disabled until then.
 */

export const POP_IN_PREVIEW_MS = 3000;
export const POP_IN_BLUR = 'blur(40px)';

export interface OutgoingPreview {
  /** Track that may leave the device during the preview. */
  track: MediaStreamTrack;
  /** Raw camera. Not added to the peer until the preview ends. */
  camera: MediaStreamTrack;
  mode: 'canvas' | 'disabled';
  /** Stop the canvas capture. Leaves the camera running. */
  releasePreview(): void;
  /** Stop the preview and the camera. */
  stop(): void;
}

export interface PreviewContext {
  filter: string;
  drawImage(source: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
}

interface PreviewCanvas {
  width: number;
  height: number;
  getContext(kind: '2d'): PreviewContext | null;
  captureStream?: (frameRate?: number) => MediaStream;
}

interface PreviewVideo {
  srcObject: MediaProvider | null;
  muted: boolean;
  playsInline: boolean;
  videoWidth: number;
  videoHeight: number;
  play(): Promise<void>;
}

export interface PreviewEnvironment {
  createCanvas(): PreviewCanvas;
  createVideo(): PreviewVideo;
  createStream(tracks: MediaStreamTrack[]): MediaStream;
  requestFrame(draw: () => void): void;
}

export function openOutgoingPreview(
  camera: MediaStreamTrack,
  environment: PreviewEnvironment = browserPreviewEnvironment(),
): OutgoingPreview {
  const canvas = tryBlurredCanvas(camera, environment);
  if (canvas) {
    return {
      track: canvas.track,
      camera,
      mode: 'canvas',
      releasePreview: canvas.stop,
      stop() {
        canvas.stop();
        camera.stop();
      },
    };
  }
  camera.enabled = false;
  return {
    track: camera,
    camera,
    mode: 'disabled',
    releasePreview() {},
    stop() {
      camera.stop();
    },
  };
}

function tryBlurredCanvas(
  camera: MediaStreamTrack,
  environment: PreviewEnvironment,
): { track: MediaStreamTrack; stop(): void } | null {
  try {
    const canvas = environment.createCanvas();
    const ctx = canvas.getContext('2d');
    if (!ctx || !('filter' in ctx) || typeof canvas.captureStream !== 'function') return null;
    const video = environment.createVideo();
    video.muted = true;
    video.playsInline = true;
    video.srcObject = environment.createStream([camera]);
    let running = true;
    const draw = () => {
      if (!running) return;
      const width = video.videoWidth || 640;
      const height = video.videoHeight || 480;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.filter = POP_IN_BLUR;
      if (!String(ctx.filter).includes('blur')) return;
      try {
        ctx.drawImage(video as CanvasImageSource, -40, -40, canvas.width + 80, canvas.height + 80);
      } catch {
        /* No decoded frame yet. An empty canvas is not a clear camera frame. */
      }
    };
    draw();
    if (!String(ctx.filter).includes('blur')) return null;
    const captured = canvas.captureStream(15);
    const track = captured.getVideoTracks()[0];
    if (!track || track === camera) return null;
    void video.play().catch(() => {});
    const loop = () => {
      if (!running) return;
      draw();
      environment.requestFrame(loop);
    };
    environment.requestFrame(loop);
    return {
      track,
      stop() {
        running = false;
        track.stop();
        video.srcObject = null;
      },
    };
  } catch {
    return null;
  }
}

function browserPreviewEnvironment(): PreviewEnvironment {
  return {
    createCanvas() {
      return document.createElement('canvas') as unknown as PreviewCanvas;
    },
    createVideo() {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      return video;
    },
    createStream(tracks) {
      return new MediaStream(tracks);
    },
    requestFrame(draw) {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(draw);
    },
  };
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
