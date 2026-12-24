import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Phone } from 'lucide-react';
import { getIngressBasePath } from '../utils/ha-env';
import { useTranslation, type TranslationKey } from '../i18n';
import { INTERCOM_SCREEN_EVENT } from './IntercomSettings';
import { createCallController, type CallController, type CallPeer, type CallSnapshot } from '../intercom/call-controller';
import { initialCallState, type CallPhase } from '../intercom/call-state';
import { createLanPeer } from '../intercom/lan-peer';
import { DEVICE_ID_RE, type IntercomServerMessage } from '../intercom/messages';
import type { OutgoingPreview } from '../intercom/pop-in-preview';
import {
  createIntercomReconnect,
  createSignalingClient,
  intercomWebSocketUrl,
  newCallId,
  type IntercomCloseInfo,
  type SignalingClient,
} from '../intercom/signaling-client';
import '../styles/intercom.css';

interface Room {
  id: string;
  label: string;
}

/** Paired screens this device may call. Tokens and this screen are left out. */
export function roomsFromDeviceList(devices: unknown): Room[] {
  if (!Array.isArray(devices)) return [];
  return devices
    .filter((device: { id?: string; kind?: string; current?: boolean }) => (
      device?.kind !== 'token'
      && device?.current !== true
      && typeof device?.id === 'string'
      && DEVICE_ID_RE.test(device.id)
    ))
    .map((device: { id: string; label?: string }) => ({
      id: device.id,
      label: device.label || device.id,
    }));
}

/**
 * The bottom nav is in use when it is actually shown: Sidebar position
 * Bottom, compact layout, or the bar's used display (phones). A bar that
 * is only in the DOM, or a width guess, does not count. Kiosk renders no bar.
 */
export function bottomNavInUse(doc: Document = document): boolean {
  const beacon = doc.querySelector('.beacon');
  if (!beacon || beacon.classList.contains('beacon--kiosk')) return false;
  const bar = beacon.querySelector('.mobile-tab-bar');
  if (!(bar instanceof HTMLElement)) return false;
  if (beacon.classList.contains('beacon--sidebar-bottom') || beacon.classList.contains('beacon--compact')) {
    return true;
  }
  const display = doc.defaultView?.getComputedStyle(bar).display ?? '';
  return display !== 'none' && display !== '';
}

/** Kid Display replaces the shell, so the Call button is the floating one. */
export function kidDisplayActive(doc: Document = document): boolean {
  return doc.querySelector('.focus-view') instanceof HTMLElement;
}

/** Dock above the bottom nav, reusing the slot the sidebar rendered. */
export function callButtonDock(doc: Document = document): HTMLElement | null {
  if (!bottomNavInUse(doc)) return null;
  const beacon = doc.querySelector('.beacon');
  if (!beacon) return null;
  const existing = beacon.querySelector('.intercom-dock');
  if (existing instanceof HTMLElement) return existing;
  const bar = beacon.querySelector('.mobile-tab-bar');
  if (!(bar instanceof HTMLElement) || !bar.parentElement) return null;
  const dock = doc.createElement('div');
  dock.className = 'intercom-dock';
  dock.setAttribute('data-intercom-dock', '');
  bar.parentElement.insertBefore(dock, bar);
  return dock;
}

export interface IntercomServices {
  connect(
    onMessage: (message: IntercomServerMessage) => void,
    onClose?: (info: IntercomCloseInfo) => void,
  ): Promise<SignalingClient>;
  createPeer(stunUrls: readonly string[]): CallPeer;
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  loadRooms(): Promise<Room[]>;
  schedule?(fn: () => void, ms: number): void;
  playChime?(): void;
  openOutgoingPreview?(camera: MediaStreamTrack): OutgoingPreview;
}

const defaultServices: IntercomServices = {
  connect(onMessage, onClose) {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const client = createSignalingClient({
      url: intercomWebSocketUrl(origin),
      onMessage,
      onClose,
    });
    return client.connect().then(() => client);
  },
  createPeer(stunUrls) {
    return createLanPeer(stunUrls);
  },
  getUserMedia(constraints) {
    const media = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!media || typeof media.getUserMedia !== 'function') {
      return Promise.reject(new Error('media devices are unavailable outside a secure context'));
    }
    return media.getUserMedia(constraints);
  },
  async loadRooms() {
    const base = getIngressBasePath();
    const res = await fetch(`${base}/beacon-auth/devices`, { cache: 'no-store' });
    const body = await res.json().catch(() => null);
    return roomsFromDeviceList(body?.devices);
  },
};

function emptySnapshot(): CallSnapshot {
  return {
    state: initialCallState(),
    peerLabel: '',
    cameraEnabled: true,
    kid: false,
    muted: false,
    cameraMuted: false,
    localStream: null,
    remoteStream: null,
    receivingPopIn: false,
    cameraLive: false,
    mediaError: false,
  };
}

/** True when the remote stream is sending a live, enabled video track. */
export function remoteStreamHasLiveVideo(stream: MediaStream | null | undefined): boolean {
  if (!stream || typeof stream.getVideoTracks !== 'function') return false;
  try {
    return stream.getVideoTracks().some((track) => track.readyState === 'live' && track.enabled);
  } catch {
    return false;
  }
}

function RemoteVideo({
  stream,
  hidden,
  onMediaEvent,
}: {
  stream: MediaStream | null;
  hidden?: boolean;
  onMediaEvent?: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    if (!stream) return;
    // play() returns a promise in browsers. jsdom's stub does not.
    try {
      void Promise.resolve(el.play()).catch((error: unknown) => {
        console.warn('[beacon] intercom remote video play failed', error);
      });
    } catch (error) {
      console.warn('[beacon] intercom remote video play failed', error);
    }
  }, [stream]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !onMediaEvent) return undefined;
    el.addEventListener('loadeddata', onMediaEvent);
    el.addEventListener('resize', onMediaEvent);
    return () => {
      el.removeEventListener('loadeddata', onMediaEvent);
      el.removeEventListener('resize', onMediaEvent);
    };
  }, [onMediaEvent, stream]);
  return (
    <video
      ref={ref}
      className={hidden ? 'intercom-remote intercom-remote--hidden' : 'intercom-remote'}
      autoPlay
      playsInline
      aria-hidden={hidden ? true : undefined}
    />
  );
}

function useRemoteVideoLive(stream: MediaStream | null): [boolean, () => void] {
  const [live, setLive] = useState(() => remoteStreamHasLiveVideo(stream));
  const refresh = useCallback(() => {
    setLive(remoteStreamHasLiveVideo(stream));
  }, [stream]);

  useEffect(() => {
    refresh();
    if (!stream) return undefined;
    const onChange = () => refresh();
    if (typeof stream.addEventListener === 'function') {
      stream.addEventListener('addtrack', onChange);
      stream.addEventListener('removetrack', onChange);
    }
    const tracks = typeof stream.getVideoTracks === 'function' ? stream.getVideoTracks() : [];
    for (const track of tracks) {
      if (typeof track.addEventListener === 'function') {
        track.addEventListener('ended', onChange);
        track.addEventListener('mute', onChange);
        track.addEventListener('unmute', onChange);
      }
    }
    return () => {
      if (typeof stream.removeEventListener === 'function') {
        stream.removeEventListener('addtrack', onChange);
        stream.removeEventListener('removetrack', onChange);
      }
      for (const track of tracks) {
        if (typeof track.removeEventListener === 'function') {
          track.removeEventListener('ended', onChange);
          track.removeEventListener('mute', onChange);
          track.removeEventListener('unmute', onChange);
        }
      }
    };
  }, [stream, refresh]);

  return [live, refresh];
}

/** Why the call screen closed, including a plain-HTTP page with no mediaDevices. */
export function intercomEndedMessageKey(
  snapshot: Pick<CallSnapshot, 'mediaError' | 'state'>,
  hasMediaDevices: boolean,
): TranslationKey {
  if (snapshot.mediaError) {
    return hasMediaDevices ? 'intercom.mediaFailed' : 'intercom.insecureContext';
  }
  switch (snapshot.state.endReason) {
    case 'unavailable':
      return 'intercom.unavailable';
    case 'busy':
      return 'intercom.busy';
    case 'camera_off':
      return 'intercom.rejectedCamera';
    case 'timeout':
      return 'intercom.timeout';
    case 'decline':
      return 'intercom.declined';
    case 'disconnect':
      return 'intercom.disconnected';
    case 'rejected':
      return 'intercom.rejected';
    default:
      return 'intercom.ended';
  }
}

/** Ringing, outgoing, connecting, and in-call (including Pop In) hold the screen awake. */
export function callSuppressesScreenSaver(phase: CallPhase): boolean {
  return phase === 'ringing' || phase === 'connecting' || phase === 'in-call';
}

/**
 * Call a paired screen, or Pop In when this screen is allowed to.
 * A normal Call leaves the camera closed until Answer. A Pop In plays a
 * chime and sends this screen's camera blurred for about three seconds.
 * Video is requested only when this screen's camera switch is on.
 */
export function IntercomCall({
  services = defaultServices,
  onActivityChange,
}: {
  services?: IntercomServices;
  /** True while a call is ringing, outgoing, or connected. False once it ends. */
  onActivityChange?: (active: boolean) => void;
}) {
  const { t } = useTranslation();
  const [snapshot, setSnapshot] = useState<CallSnapshot>(emptySnapshot);
  const [controller, setController] = useState<CallController | null>(null);
  const [picker, setPicker] = useState(false);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomsNote, setRoomsNote] = useState('');
  const [paired, setPaired] = useState(false);
  const [showCallButton, setShowCallButton] = useState(true);
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const deviceIdRef = useRef('');

  useEffect(() => {
    let socket: SignalingClient | null = null;
    let stopped = false;
    function send(run: (client: SignalingClient) => boolean): boolean {
      if (stopped || !socket) return false;
      return run(socket);
    }
    const call = createCallController({
      transport: {
        invite: (callId, targetDeviceId, dropIn) => send((client) => client.invite(callId, targetDeviceId, dropIn)),
        accept: (callId) => send((client) => client.accept(callId)),
        decline: (callId) => send((client) => client.decline(callId)),
        hangup: (callId) => send((client) => client.hangup(callId)),
        offer: (callId, sdp) => send((client) => client.offer(callId, sdp)),
        answer: (callId, sdp) => send((client) => client.answer(callId, sdp)),
        ice: (callId, candidate) => send((client) => client.ice(callId, candidate)),
      },
      getUserMedia: services.getUserMedia,
      createPeer: services.createPeer,
      newCallId,
      schedule: services.schedule,
      playChime: services.playChime,
      openOutgoingPreview: services.openOutgoingPreview,
      onChange: (next) => {
        if (!stopped) setSnapshot(next);
      },
    });
    setController(call);

    function endOpenCall() {
      const snap = call.snapshot();
      if (!snap.state.callId || snap.state.phase === 'idle' || snap.state.phase === 'ended') return;
      call.onSignal({
        type: 'hangup',
        callId: snap.state.callId,
        fromDeviceId: null,
        reason: 'disconnect',
      });
    }

    const bridge: { noteClose: (info: IntercomCloseInfo) => void } = {
      noteClose: () => {},
    };
    let generation = 0;
    const reconnect = createIntercomReconnect({
      async open() {
        const gen = ++generation;
        let sawClose = false;
        const connected = await services.connect((message) => {
          if (gen !== generation) return;
          if (message.type === 'hello') {
            const id = typeof message.deviceId === 'string' ? message.deviceId : '';
            deviceIdRef.current = DEVICE_ID_RE.test(id) ? id : '';
            if (!stopped) {
              setPaired(deviceIdRef.current !== '');
              setShowCallButton(message.screen?.showCallButton !== false);
            }
          }
          call.onSignal(message);
        }, (info) => {
          if (gen !== generation) return;
          sawClose = true;
          const hadSocket = socket != null;
          socket = null;
          if (hadSocket) endOpenCall();
          bridge.noteClose(info);
        });
        if (stopped || gen !== generation) {
          connected.close();
          if (stopped) throw new Error('intercom signaling stopped');
          return;
        }
        if (sawClose) return;
        socket = connected;
      },
    });
    bridge.noteClose = (info) => reconnect.noteClose(info);

    function onVisibility() {
      if (document.visibilityState === 'visible') reconnect.wake();
    }
    function onOnline() {
      reconnect.wake();
    }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    reconnect.start();

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      reconnect.stop();
      socket?.close();
      socket = null;
    };
  }, [services]);

  useEffect(() => {
    if (!paired) return undefined;
    let cancelled = false;
    services.loadRooms().then((next) => {
      if (!cancelled) setRooms(next);
    }).catch(() => {
      if (!cancelled) setRooms([]);
    });
    return () => { cancelled = true; };
  }, [paired, services]);

  useEffect(() => {
    function onScreen(event: Event) {
      const detail = (event as CustomEvent<{ deviceId?: string; screen?: { showCallButton?: boolean } }>).detail;
      if (!detail || detail.deviceId !== deviceIdRef.current) return;
      setShowCallButton(detail.screen?.showCallButton !== false);
    }
    window.addEventListener(INTERCOM_SCREEN_EVENT, onScreen);
    return () => window.removeEventListener(INTERCOM_SCREEN_EVENT, onScreen);
  }, []);

  const phase = snapshot.state.phase;
  const holdScreen = callSuppressesScreenSaver(phase);
  const onActivityChangeRef = useRef(onActivityChange);
  onActivityChangeRef.current = onActivityChange;

  useEffect(() => {
    onActivityChangeRef.current?.(holdScreen);
  }, [holdScreen]);

  useEffect(() => () => {
    onActivityChangeRef.current?.(false);
  }, []);

  const incoming = phase === 'ringing' && snapshot.state.role === 'callee';
  const calling = phase === 'ringing' && snapshot.state.role === 'caller';
  const preview = snapshot.receivingPopIn && (phase === 'connecting' || phase === 'in-call');
  const live = !snapshot.receivingPopIn && (phase === 'connecting' || phase === 'in-call');
  const showOverlay = incoming || calling || preview || live || phase === 'ended';
  const canPopIn = snapshot.cameraEnabled && !snapshot.kid;
  const showLaunch = paired && showCallButton && rooms.length > 0 && !showOverlay && !picker;

  useLayoutEffect(() => {
    if (!showLaunch) {
      setDock(null);
      return undefined;
    }
    const place = () => setDock(callButtonDock(document));
    place();
    window.addEventListener('resize', place);
    const beacon = document.querySelector('.beacon');
    const observer = beacon ? new MutationObserver(place) : null;
    if (beacon && observer) observer.observe(beacon, { attributes: true, attributeFilter: ['class'] });
    return () => {
      window.removeEventListener('resize', place);
      observer?.disconnect();
    };
  }, [showLaunch]);

  async function openPicker() {
    setPicker(true);
    setRoomsNote('');
    try {
      const next = await services.loadRooms();
      setRooms(next);
      if (next.length === 0) setRoomsNote(t('intercom.noScreens'));
    } catch {
      setRooms([]);
      setRoomsNote(t('intercom.noScreens'));
    }
  }

  function start(room: Room, popIn: boolean) {
    setPicker(false);
    controller?.place(room.id, room.label, popIn);
  }

  const inActiveCall = preview || live;
  const [remoteVideoLive, refreshRemoteVideo] = useRemoteVideoLive(
    inActiveCall ? snapshot.remoteStream : null,
  );
  const audioOnlyCaption = snapshot.cameraEnabled
    ? t('intercom.audioOnly')
    : t('intercom.cameraOff');
  const callTitle = preview
    ? t('intercom.incomingPopIn', { name: snapshot.peerLabel })
    : t('intercom.inCall', { name: snapshot.peerLabel });

  const stage = inActiveCall && (
    <div className="intercom-call" data-intercom-call="fullscreen">
      <div className={`intercom-stage${remoteVideoLive ? '' : ' intercom-stage--audio'}`}>
        <RemoteVideo
          stream={snapshot.remoteStream}
          hidden={!remoteVideoLive}
          onMediaEvent={refreshRemoteVideo}
        />
        {!remoteVideoLive && (
          <div className="intercom-audio-stage">
            <div className="intercom-audio-avatar" aria-hidden="true">
              <Phone size={56} strokeWidth={2} />
            </div>
            <p className="intercom-audio-name">{snapshot.peerLabel}</p>
            <p className="intercom-audio-caption">{audioOnlyCaption}</p>
          </div>
        )}
        {snapshot.cameraLive && snapshot.localStream && (
          <video
            className="intercom-local"
            autoPlay
            playsInline
            muted
            ref={(node) => {
              if (node && snapshot.localStream) node.srcObject = snapshot.localStream;
            }}
          />
        )}
      </div>
      <header className="intercom-call-header">
        <h2>{callTitle}</h2>
        {snapshot.cameraLive && (
          <p className="intercom-live-camera" role="status">{t('intercom.cameraLive')}</p>
        )}
        {!remoteVideoLive && (
          <p className="intercom-audio-only">{audioOnlyCaption}</p>
        )}
      </header>
      <div className="intercom-actions intercom-call-controls">
        <button type="button" className="intercom-quiet" onClick={() => controller?.toggleMute()}>
          {snapshot.muted ? t('intercom.unmute') : t('intercom.mute')}
        </button>
        {snapshot.cameraEnabled && (snapshot.localStream?.getVideoTracks().length ?? 0) > 0 && (
          <button type="button" className="intercom-quiet" onClick={() => controller?.toggleCamera()}>
            {snapshot.cameraMuted ? t('intercom.cameraOn') : t('intercom.cameraOffAction')}
          </button>
        )}
        <button type="button" className="intercom-hangup" onClick={() => controller?.hangup()}>
          {t('intercom.hangup')}
        </button>
      </div>
    </div>
  );

  const kidLaunch = showLaunch && !dock && kidDisplayActive();
  const launchButton = showLaunch ? (
    <button
      type="button"
      className={`settings-btn settings-btn--primary intercom-launch${dock ? ' intercom-launch--docked' : ''}${kidLaunch ? ' intercom-launch--kid' : ''}`}
      onClick={() => { void openPicker(); }}
    >
      {kidLaunch && (
        <span className="intercom-launch-icon" aria-hidden="true">
          <Phone size={28} strokeWidth={2.25} />
        </span>
      )}
      <span className="intercom-launch-label">{t('intercom.call')}</span>
    </button>
  ) : null;

  return (
    <>
      {launchButton && dock ? createPortal(launchButton, dock) : launchButton}
      {(showOverlay || picker) && (
        <div
          className={`intercom-overlay${inActiveCall ? ' intercom-overlay--call' : ''}`}
          role="dialog"
          aria-modal="true"
        >
          {inActiveCall ? stage : (
            <div className="intercom-card">
              {picker && !showOverlay && (
                <>
                  <h2>{t('intercom.pickRoom')}</h2>
                  {roomsNote && <p>{roomsNote}</p>}
                  <div className="intercom-rooms">
                    {rooms.map((room) => (
                      <div key={room.id} className="intercom-room">
                        <button type="button" onClick={() => start(room, false)}>
                          {room.label}
                        </button>
                        {canPopIn && (
                          <button
                            type="button"
                            aria-label={`${t('intercom.popIn')} ${room.label}`}
                            onClick={() => start(room, true)}
                          >
                            {t('intercom.popIn')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="intercom-actions">
                    <button type="button" className="intercom-quiet" onClick={() => setPicker(false)}>
                      {t('intercom.cancel')}
                    </button>
                  </div>
                </>
              )}
              {incoming && (
                <>
                  <h2>{t('intercom.incoming', { name: snapshot.peerLabel })}</h2>
                  <div className="intercom-actions">
                    <button type="button" className="intercom-answer" onClick={() => controller?.answer()}>
                      {t('intercom.answer')}
                    </button>
                    <button type="button" className="intercom-decline" onClick={() => controller?.decline()}>
                      {t('intercom.decline')}
                    </button>
                  </div>
                </>
              )}
              {calling && (
                <>
                  <h2>{t('intercom.calling', { name: snapshot.peerLabel })}</h2>
                  <div className="intercom-actions">
                    <button type="button" className="intercom-hangup" onClick={() => controller?.hangup()}>
                      {t('intercom.hangup')}
                    </button>
                  </div>
                </>
              )}
              {phase === 'ended' && (
                <>
                  <h2>{t(intercomEndedMessageKey(
                    snapshot,
                    typeof navigator !== 'undefined' && navigator.mediaDevices != null,
                  ))}</h2>
                  <div className="intercom-actions">
                    <button type="button" className="intercom-quiet" onClick={() => controller?.dismiss()}>
                      {t('intercom.close')}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
