import { useEffect, useRef, useState } from 'react';
import { FocusBeacon } from './FocusScene';
import { hasWebGL, selectLighthouseMode, type LighthouseMode } from './lighthouse-mode';
import type { LighthouseHandle, LighthouseVariant } from './lighthouse-scene';
import { prefersReducedMotion } from './kid-model';

interface KidLighthouse3DProps {
  /** 0–1. Lamp, beam length, and beam opacity follow routine completion. */
  progress: number;
  variant?: LighthouseVariant;
  /** Header WebGL pauses while the celebration lighthouse is up. */
  paused?: boolean;
}

function initialMode(): LighthouseMode {
  return selectLighthouseMode({
    reducedMotion: prefersReducedMotion(),
    webgl: hasWebGL(),
  });
}

/**
 * Beacon lighthouse for Kid Display. Three.js loads only after this mounts
 * and only when WebGL and motion are available. Otherwise the SVG mark is used.
 */
export function KidLighthouse3D({
  progress,
  variant = 'header',
  paused = false,
}: KidLighthouse3DProps) {
  const [mode, setMode] = useState<LighthouseMode>(initialMode);
  const [ready, setReady] = useState(false);
  const [offscreen, setOffscreen] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<LighthouseHandle | null>(null);
  const progressRef = useRef(progress);
  const variantRef = useRef(variant);
  const pausedRef = useRef(paused || offscreen || hidden);
  progressRef.current = progress;
  variantRef.current = variant;
  pausedRef.current = paused || offscreen || hidden;

  useEffect(() => {
    if (mode !== 'webgl') return;
    const host = hostRef.current;
    if (!host) return;
    const onVis = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(([entry]) => {
        setOffscreen(!entry.isIntersecting);
      }, { threshold: 0.01 });
      observer.observe(host);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      observer?.disconnect();
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'webgl') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let handle: LighthouseHandle | null = null;
    import('./lighthouse-scene')
      .then(({ mountLighthouse }) => {
        if (cancelled) return;
        handle = mountLighthouse(canvas, {
          progress: progressRef.current,
          variant: variantRef.current,
          onContextLost: () => {
            if (!cancelled) setMode('svg');
          },
          onReady: () => {
            if (!cancelled) setReady(true);
          },
        });
        handle.setPaused(pausedRef.current);
        handleRef.current = handle;
      })
      .catch(() => {
        if (!cancelled) setMode('svg');
      });
    return () => {
      cancelled = true;
      handle?.dispose();
      handleRef.current = null;
    };
  }, [mode]);

  useEffect(() => {
    handleRef.current?.setProgress(progress);
  }, [progress]);

  useEffect(() => {
    handleRef.current?.setVariant(variant);
  }, [variant]);

  useEffect(() => {
    handleRef.current?.setPaused(paused || offscreen || hidden);
  }, [paused, offscreen, hidden]);

  if (mode === 'svg') {
    return (
      <div className={`kid-lighthouse kid-lighthouse--${variant}`} data-lighthouse="svg" data-ready="true">
        <FocusBeacon glow={progress} />
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      className={`kid-lighthouse kid-lighthouse--${variant}`}
      data-lighthouse="webgl"
      data-ready={ready ? 'true' : 'false'}
    >
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}
