import { useState, useEffect, useCallback, useRef } from 'react';
import { Photo, PhotoSource } from '../types/photos';
import { getPhotos } from '../api/photos';

interface UsePhotosReturn {
  currentPhoto: Photo | null;
  nextPhoto: () => void;
  previousPhoto: () => void;
  isActive: boolean;
  setActive: (active: boolean) => void;
  photoCount: number;
  currentIndex: number;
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
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const preloadRef = useRef<HTMLImageElement | null>(null);

  // Load photos on mount, then reload so signed URLs never go stale on a wall display.
  useEffect(() => {
    let cancelled = false;

    const load = (reset: boolean) => {
      getPhotos(sources, photoDirectory).then((result) => {
        if (cancelled) return;
        setPhotos(result);
        if (reset) setCurrentIndex(0);
        else setCurrentIndex((prev) => (result.length > 0 ? prev % result.length : 0));
      }).catch(console.error);
    };
    load(true);
    const reload = setInterval(() => load(false), RELOAD_MS);

    return () => {
      cancelled = true;
      clearInterval(reload);
    };
  }, [sources.join(','), photoDirectory]); // eslint-disable-line react-hooks/exhaustive-deps

  // Preload the next photo for smooth transitions
  useEffect(() => {
    if (photos.length < 2) return;
    const nextIdx = (currentIndex + 1) % photos.length;
    const img = new Image();
    img.src = photos[nextIdx].url;
    preloadRef.current = img;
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
  };
}
