import { useEffect, useState } from 'react';
import { kidPhotoImageUrl, resolveKidPhotoImageUrl } from './kid-photo';

/**
 * Resolves a kid photo id/path to a URL safe for `<img src>`.
 * In on-device mode, IndexedDB-backed ids become data URLs — never `on-device://`.
 */
export function useResolvedKidPhotoUrl(photo: string | undefined): string | undefined {
  const immediate = kidPhotoImageUrl(photo);
  const needsResolve = Boolean(immediate?.startsWith('on-device://'));
  const [resolved, setResolved] = useState<string | undefined>(
    needsResolve ? undefined : immediate,
  );

  useEffect(() => {
    let cancelled = false;
    if (!needsResolve) {
      setResolved(immediate);
      return;
    }
    setResolved(undefined);
    void resolveKidPhotoImageUrl(photo).then((url) => {
      if (!cancelled) setResolved(url);
    });
    return () => {
      cancelled = true;
    };
  }, [photo, immediate, needsResolve]);

  return resolved;
}

/** True when a URL is safe to pass to `<img src>` (not an unresolved on-device scheme). */
export function isDisplayableImageUrl(url: string | undefined): boolean {
  if (!url) return false;
  return !url.startsWith('on-device://');
}
