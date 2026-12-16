import { useState, useEffect, useCallback, useRef } from 'react';
import { Photo, PhotoSource } from '../types/photos';
import { withDeviceSession } from '../api/device-session';
import { getPhotos } from '../api/photos';

interface UsePhotosReturn {
  currentPhoto: Photo | null;
  nextPhoto: () => void;
  previousPhoto: () => void;
  isActive: boolean;
  setActive: (active: boolean) => void;
  photoCount: number;
  currentIndex: number;
  /** True until the first load settles. A later reload keeps the previous photos. */
  loading: boolean;
  /** Set when a load throws. Photos already on screen stay until a load succeeds. */
  error: Error | null;
}

const DEFAULT_INTERVAL = 30; // seconds
/** Home Assistant's signed media URLs expire after 24 hours; reload well before. */
const RELOAD_MS = 6 * 60 * 60 * 1000;

export function usePhotos(
  sources: PhotoSource[] = ['ha_media', 'local', 'google_photos'],
  intervalSeconds: number = DEFAULT_INTERVAL,
  photoDirectory?: string,
): UsePhotosReturn {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isActive, setActive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const preloadRef = useRef<HTMLImageElement | null>(null);

  // Load photos on mount, then reload so signed URLs never go stale on a wall display.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const load = (reset: boolean) => {
      getPhotos(sources, photoDirectory).then((result) => {
        if (cancelled) return;
        setError(null);
        setPhotos(result);
        setLoading(false);
        if (reset) setCurrentIndex(0);
        else setCurrentIndex((prev) => (result.length > 0 ? prev % result.length : 0));
      }).catch((err: unknown) => {
        if (cancelled) return;
        console.error(err);
        setError(err instanceof Error ? err : new Error('Failed to load photos'));
        setLoading(false);
      });
    };
    load(true);
    const reload = setInterval(() => load(false), RELOAD_MS);

    return () => {
      cancelled = true;
      clearInterval(reload);
      releasePreload(preloadRef.current);
      preloadRef.current = null;
    };
  }, [sources.join(','), photoDirectory]); // eslint-disable-line react-hooks/exhaustive-deps

  // Preload the next photo for smooth transitions
  useEffect(() => {
    if (photos.length < 2) return;
    const nextIdx = (currentIndex + 1) % photos.length;
    const img = new Image();
    // Image loads do not go through the fetch wrapper, so a Beacon photo
    // needs the paired origin and the session query on native.
    img.src = withDeviceSession(photos[nextIdx].url);
    preloadRef.current = img;
    return () => {
      releasePreload(img);
      if (preloadRef.current === img) preloadRef.current = null;
    };
  }, [currentIndex, photos]);

  // Auto-cycle timer
  useEffect(() => {
    if (!isActive || photos.length < 2) return;

    timerRef.current = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % photos.length);
    }, intervalSeconds * 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isActive, photos.length, intervalSeconds]);

  const nextPhoto = useCallback(() => {
    if (photos.length === 0) return;
    setCurrentIndex((prev) => (prev + 1) % photos.length);
  }, [photos.length]);

  const previousPhoto = useCallback(() => {
    if (photos.length === 0) return;
    setCurrentIndex((prev) => (prev - 1 + photos.length) % photos.length);
  }, [photos.length]);

  const currentPhoto = photos.length > 0 ? photos[currentIndex] : null;

  return {
    currentPhoto,
    nextPhoto,
    previousPhoto,
    isActive,
    setActive,
    photoCount: photos.length,
    currentIndex,
    loading,
    error,
  };
}

function releasePreload(img: HTMLImageElement | null): void {
  if (!img) return;
  img.onload = null;
  img.onerror = null;
  img.src = '';
}
