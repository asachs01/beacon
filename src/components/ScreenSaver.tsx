import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { format } from 'date-fns';
import { withDeviceSession } from '../api/device-session';
import { cameraScreensaverAvailable, haCameraSnapshotUrl } from '../api/ha-camera';
import {
  normalizeScreenSaverMode,
  screenSaverModeShowsCamera,
  screenSaverModeShowsPhotos,
  type ScreenSaverMode,
} from '../display/screen-saver-mode';
import {
  normalizeScreenSaverPhotoFit,
  type ScreenSaverPhotoFit,
} from '../display/screen-saver-photo-fit';
import {
  normalizeScreenSaverCameraEntity,
  normalizeScreenSaverTiles,
} from '../display/screen-saver-tiles';
import type { BeaconSettings } from '../hooks/useSettings';
import { useHaEntities } from '../hooks/useHaEntities';
import { usePhotos } from '../hooks/usePhotos';
import { useTranslation } from '../i18n';
import type { PhotoTransition } from '../types/photos';

const POSITION_INTERVAL = 30_000; // move clock every 30s
const CAMERA_POLL_MS = 8_000;
const PHOTO_SOURCES = ['ha_media', 'local', 'google_photos'] as const;

type Phase = 'awake' | 'dim' | 'screensaver';

interface ScreenSaverProps {
  enabled?: boolean;
  dimTimeoutMin?: number;
  /** Minutes of inactivity before the screensaver. Defaults to 5, matching `screenSaverTimeout`. */
  screenSaverTimeoutMin?: number;
  /** Clock is the default so existing installs keep the floating clock. */
  mode?: ScreenSaverMode;
  photoDirectory?: string;
  photoInterval?: number;
  photoTransition?: PhotoTransition;
  /** Cover (default) crops; contain letterboxes so the whole image fits. */
  photoFit?: ScreenSaverPhotoFit;
  cameraEntity?: string;
  tiles?: string[];
  showWeather?: boolean;
  weatherText?: string;
  /**
   * Wake immediately and stay awake. An intercom call sets this while it is
   * ringing, outgoing, or connected. Clearing it restarts the idle timer.
   */
  suppressed?: boolean;
}

type DisplayScreenSaverSettings = Pick<
  BeaconSettings,
  | 'screenSaverEnabled'
  | 'dimTimeout'
  | 'screenSaverTimeout'
  | 'screenSaverMode'
  | 'screenSaverPhotoFit'
  | 'screenSaverCameraEntity'
  | 'screenSaverTiles'
  | 'photoDirectory'
  | 'photoInterval'
  | 'photoTransition'
  | 'showWeatherOnPhotos'
>;

/** Same display settings on the main dashboard and on Kid Display. */
export function DisplayScreenSaver({
  settings,
  suppressed = false,
  weatherText,
}: {
  settings: DisplayScreenSaverSettings;
  suppressed?: boolean;
  /** Formatted current weather for the photo screensaver overlay. */
  weatherText?: string;
}) {
  return (
    <ScreenSaver
      enabled={settings.screenSaverEnabled}
      dimTimeoutMin={settings.dimTimeout}
      screenSaverTimeoutMin={settings.screenSaverTimeout}
      mode={settings.screenSaverMode}
      photoDirectory={settings.photoDirectory}
      photoInterval={settings.photoInterval}
      photoTransition={settings.photoTransition}
      photoFit={settings.screenSaverPhotoFit}
      cameraEntity={settings.screenSaverCameraEntity}
      tiles={settings.screenSaverTiles}
      showWeather={settings.showWeatherOnPhotos}
      weatherText={weatherText}
      suppressed={suppressed}
    />
  );
}

export function ScreenSaver({
  enabled = true,
  dimTimeoutMin = 5,
  screenSaverTimeoutMin = 5,
  mode = 'clock',
  photoDirectory,
  photoInterval = 30,
  photoTransition = 'fade',
  photoFit = 'cover',
  cameraEntity = '',
  tiles = [],
  showWeather = false,
  weatherText,
  suppressed = false,
}: ScreenSaverProps) {
  const requestedMode = normalizeScreenSaverMode(mode);
  const fit = normalizeScreenSaverPhotoFit(photoFit);
  const cameraId = normalizeScreenSaverCameraEntity(cameraEntity);
  const tileIds = normalizeScreenSaverTiles(tiles);
  const [phase, setPhase] = useState<Phase>('awake');
  const [photoFallback, setPhotoFallback] = useState(false);
  const [cameraFallback, setCameraFallback] = useState(false);
  const releasedSuppressionRef = useRef(false);
  const [now, setNow] = useState(new Date());
  const [position, setPosition] = useState({ x: 50, y: 50 });
  const lastActivityRef = useRef(Date.now());
  /** Chromium synthesizes mouse events after touch; those must not pin idle awake (#432). */
  const lastTouchAtRef = useRef(0);
  const overlayRef = useRef<HTMLDivElement>(null);

  const dimAfterMs = dimTimeoutMin * 60 * 1000;
  const screenSaverAfterMs = screenSaverTimeoutMin * 60 * 1000;
  const photosRequested = screenSaverModeShowsPhotos(requestedMode);
  const cameraRequested = screenSaverModeShowsCamera(requestedMode) && cameraScreensaverAvailable();
  const showPhotos = phase === 'screensaver' && photosRequested && !photoFallback;
  const showCamera = phase === 'screensaver' && cameraRequested && !cameraFallback && Boolean(cameraId);
  const showTiles = phase === 'screensaver' && tileIds.length > 0;
  const showClock = phase === 'screensaver' && (
    (!showPhotos && !showCamera)
    || requestedMode === 'photos_clock'
    || requestedMode === 'camera_clock'
  );
  const moveOverlay = showClock || showTiles;

  const wake = useCallback((event?: Event) => {
    if (event && (event.type === 'mousemove' || event.type === 'click')) {
      const mouse = event as MouseEvent & {
        sourceCapabilities?: { firesTouchEvents?: boolean };
      };
      if (mouse.sourceCapabilities?.firesTouchEvents) return;
      // Compatibility mouse after a real touch — ignore briefly so a leftover
      // mouse pointer from a kiosk corner gesture cannot stall dim/screensaver.
      if (Date.now() - lastTouchAtRef.current < 1500) return;
    }
    lastActivityRef.current = Date.now();
    setPhase('awake');
  }, []);

  const onPhotosUnavailable = useCallback(() => {
    setPhotoFallback(true);
  }, []);

  const onCameraUnavailable = useCallback(() => {
    setCameraFallback(true);
  }, []);

  useEffect(() => {
    setPhotoFallback(false);
    setCameraFallback(false);
  }, [requestedMode, cameraId]);

  useEffect(() => {
    if (phase !== 'screensaver') {
      setPhotoFallback(false);
      setCameraFallback(false);
    }
  }, [phase]);

  useEffect(() => {
    if (phase !== 'screensaver' || !cameraRequested) return;
    if (!cameraId) setCameraFallback(true);
  }, [phase, cameraRequested, cameraId]);

  // Listen for user interaction globally
  useEffect(() => {
    const onMouseMove = (event: Event) => wake(event);
    const onClick = (event: Event) => wake(event);
    const onKeyDown = () => wake();
    const onScroll = () => wake();
    const onTouchStart = (event: TouchEvent) => {
      lastTouchAtRef.current = Date.now();
      if (event.target instanceof Node && overlayRef.current?.contains(event.target)) {
        event.preventDefault();
      }
      wake();
    };
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('click', onClick, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('touchstart', onTouchStart);
    };
  }, [wake]);

  // Idle timer — check every 10 seconds. The demo Bombadil seed (`?bombadil=1`)
  // uses a 1s poll so the short seeded idle is observable under the fuzzer
  // without a multi-minute blocked custom action (Bombadil aborts those).
  useEffect(() => {
    if (!enabled || suppressed) return;

    const check = () => {
      const idle = Date.now() - lastActivityRef.current;
      if (idle >= screenSaverAfterMs) {
        setPhase('screensaver');
      } else if (idle >= dimAfterMs) {
        setPhase('dim');
      }
    };

    const bombadilDemo = import.meta.env.VITE_DEMO === 'true'
      && typeof window !== 'undefined'
      && new URLSearchParams(window.location.search).has('bombadil');
    const interval = setInterval(check, bombadilDemo ? 1_000 : 10_000);
    return () => clearInterval(interval);
  }, [enabled, suppressed, dimAfterMs, screenSaverAfterMs]);

  // Wake before paint so a call does not flash the saver. Clearing the hold
  // restarts the idle window; a long call must not count as idle time.
  useLayoutEffect(() => {
    if (!enabled) {
      setPhase('awake');
      return;
    }
    if (suppressed) {
      lastActivityRef.current = Date.now();
      setPhase('awake');
      releasedSuppressionRef.current = true;
      return;
    }
    if (releasedSuppressionRef.current) {
      lastActivityRef.current = Date.now();
      setPhase('awake');
      releasedSuppressionRef.current = false;
    }
  }, [enabled, suppressed]);

  // Clock tick for screensaver
  useEffect(() => {
    if (!showClock) return;
    const interval = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(interval);
  }, [showClock]);

  // Move screensaver clock and tiles periodically to prevent burn-in
  useEffect(() => {
    if (!moveOverlay) return;

    const move = () => {
      setPosition({
        x: 15 + Math.random() * 70, // 15%–85%
        y: 15 + Math.random() * 70,
      });
    };

    move(); // initial position
    const interval = setInterval(move, POSITION_INTERVAL);
    return () => clearInterval(interval);
  }, [moveOverlay]);

  if (!enabled || phase === 'awake') return null;

  const onOverlayClick = (event: React.MouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    wake();
  };

  if (phase === 'dim') {
    return <div ref={overlayRef} className="screensaver-dim" data-testid="screensaver-dim" onClick={onOverlayClick} />;
  }

  const visibleMode = showPhotos || showCamera ? requestedMode : 'clock';
  const photoWeather = visibleMode === 'photos_clock' && showWeather && weatherText;

  return (
    <div
      ref={overlayRef}
      className="screensaver-overlay"
      data-testid="screensaver-overlay"
      data-screensaver-mode={visibleMode}
      onClick={onOverlayClick}
    >
      {showPhotos && (
        <ScreenSaverSlideshow
          photoDirectory={photoDirectory}
          intervalSeconds={photoInterval}
          transition={photoTransition}
          photoFit={fit}
          onUnavailable={onPhotosUnavailable}
        />
      )}
      {showCamera && (
        <ScreenSaverCamera
          entityId={cameraId}
          photoFit={fit}
          onUnavailable={onCameraUnavailable}
        />
      )}
      {(showClock || showTiles) && (
        <div
          className={`screensaver-clock${photoWeather ? ' screensaver-clock--weather' : ''}`}
          data-testid={showClock ? 'screensaver-clock' : 'screensaver-tiles-anchor'}
          style={{
            left: `${position.x}%`,
            top: `${position.y}%`,
            // Move within the space left after accounting for the entire clock and weather.
            transform: photoWeather ? `translate(-${position.x}%, -${position.y}%)` : undefined,
          }}
        >
          {showClock && (
            <>
              <div className="screensaver-time">{format(now, 'h:mm')}</div>
              <div className="screensaver-date">{format(now, 'EEEE, MMMM d')}</div>
              {photoWeather && <div className="photo-frame-weather">{photoWeather}</div>}
            </>
          )}
          {showTiles && <ScreenSaverTiles entityIds={tileIds} />}
        </div>
      )}
    </div>
  );
}

function ScreenSaverSlideshow({
  photoDirectory,
  intervalSeconds,
  transition,
  photoFit,
  onUnavailable,
}: {
  photoDirectory?: string;
  intervalSeconds: number;
  transition: PhotoTransition;
  photoFit: ScreenSaverPhotoFit;
  onUnavailable: () => void;
}) {
  const { t } = useTranslation();
  const { currentPhoto, photoCount, loading } = usePhotos(
    [...PHOTO_SOURCES],
    intervalSeconds,
    photoDirectory,
  );

  useEffect(() => {
    if (loading || photoCount > 0) return;
    onUnavailable();
  }, [loading, photoCount, onUnavailable]);

  if (!currentPhoto) return null;

  const src = withDeviceSession(currentPhoto.url);
  const motion = transition === 'slide' ? 'slide' : 'fade';

  return (
    <div
      key={currentPhoto.url}
      className={`screensaver-photo screensaver-photo--${motion} screensaver-photo--fit-${photoFit}`}
      data-testid="screensaver-photo"
      data-photo-fit={photoFit}
    >
      <img src={src} alt={currentPhoto.caption || t('photoFrame.photoAlt')} />
    </div>
  );
}

function ScreenSaverCamera({
  entityId,
  photoFit,
  onUnavailable,
}: {
  entityId: string;
  photoFit: ScreenSaverPhotoFit;
  onUnavailable: () => void;
}) {
  const { t } = useTranslation();
  const [src, setSrc] = useState<string | null>(null);
  const [drift, setDrift] = useState({ x: 0, y: 0 });
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const url = haCameraSnapshotUrl(entityId, Date.now());
      if (!url) {
        onUnavailable();
        return;
      }
      try {
        const response = await fetch(url, { cache: 'no-store' });
        const type = response.headers.get('content-type') || '';
        if (!response.ok || !type.startsWith('image/')) {
          onUnavailable();
          return;
        }
        const blob = await response.blob();
        if (cancelled) return;
        const next = URL.createObjectURL(blob);
        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = next;
        setSrc(next);
      } catch {
        if (!cancelled) onUnavailable();
      }
    };

    void load();
    const interval = setInterval(() => { void load(); }, CAMERA_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [entityId, onUnavailable]);

  useEffect(() => {
    const move = () => {
      setDrift({
        x: (Math.random() * 4) - 2,
        y: (Math.random() * 4) - 2,
      });
    };
    move();
    const interval = setInterval(move, POSITION_INTERVAL);
    return () => clearInterval(interval);
  }, []);

  if (!src) return null;

  return (
    <div
      className={`screensaver-camera screensaver-photo--fit-${photoFit}`}
      data-testid="screensaver-camera"
      data-photo-fit={photoFit}
      style={{ transform: `translate(${drift.x}%, ${drift.y}%)` }}
    >
      <img src={src} alt={t('screensaver.cameraAlt')} />
    </div>
  );
}

function ScreenSaverTiles({ entityIds }: { entityIds: string[] }) {
  const entities = useHaEntities(entityIds);
  return (
    <div className="screensaver-tiles" data-testid="screensaver-tiles">
      {entityIds.map((entityId) => {
        const entity = entities[entityId] ?? null;
        const name = typeof entity?.attributes.friendly_name === 'string'
          ? entity.attributes.friendly_name
          : entityId;
        const unit = entity?.attributes.unit_of_measurement;
        return (
          <div key={entityId} className="screensaver-tile dash-ha-card" data-testid="screensaver-tile">
            <div className="screensaver-tile-name">{name}</div>
            <div className="dash-ha-card-state">
              {entity ? entity.state : '—'}
              {typeof unit === 'string' && entity ? <span className="dash-ha-card-unit">{unit}</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
