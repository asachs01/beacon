import { useEffect, useState } from 'react';
import { getIngressBasePath } from '../utils/ha-env';
import { useTranslation } from '../i18n';
import { createCallController, type CallController, type CallPeer, type CallSnapshot } from '../intercom/call-controller';
import { initialCallState } from '../intercom/call-state';
import { createLanPeer } from '../intercom/lan-peer';
import { DEVICE_ID_RE, type IntercomServerMessage } from '../intercom/messages';
import { createSignalingClient, intercomWebSocketUrl, newCallId, type SignalingClient } from '../intercom/signaling-client';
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

export interface IntercomServices {
  connect(onMessage: (message: IntercomServerMessage) => void): Promise<SignalingClient>;
  createPeer(stunUrls: readonly string[]): CallPeer;
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  loadRooms(): Promise<Room[]>;
}

const defaultServices: IntercomServices = {
  connect(onMessage) {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const client = createSignalingClient({
      url: intercomWebSocketUrl(origin),
      onMessage,
    });
    return client.connect().then(() => client);
  },
  createPeer(stunUrls) {
    return createLanPeer(stunUrls);
  },
  getUserMedia(constraints) {
    return navigator.mediaDevices.getUserMedia(constraints);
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
    cameraEnabled: false,
    muted: false,
    localStream: null,
    remoteStream: null,
    mediaError: false,
  };
}

/**
 * Ring a paired screen and answer with a LAN peer connection.
 * The camera stays closed until the other screen answers, or this screen
 * taps Answer. Video is requested only when this screen's camera switch is on.
 */
export function IntercomCall({ services = defaultServices }: { services?: IntercomServices }) {
  const { t } = useTranslation();
  const [snapshot, setSnapshot] = useState<CallSnapshot>(emptySnapshot);
  const [controller, setController] = useState<CallController | null>(null);
  const [picker, setPicker] = useState(false);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomsNote, setRoomsNote] = useState('');

  useEffect(() => {
    let socket: SignalingClient | null = null;
    let stopped = false;
    const queued: Array<(client: SignalingClient) => void> = [];
    function send(run: (client: SignalingClient) => boolean): boolean {
      if (stopped) return false;
      if (socket) return run(socket);
      queued.push(run);
      return true;
    }
    const call = createCallController({
      transport: {
        invite: (callId, targetDeviceId) => send((client) => client.invite(callId, targetDeviceId, false)),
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
      onChange: (next) => {
        if (!stopped) setSnapshot(next);
      },
    });
    setController(call);
    services.connect((message) => call.onSignal(message)).then((connected) => {
      if (stopped) {
        connected.close();
        return;
      }
      socket = connected;
      for (const run of queued.splice(0)) run(connected);
    }).catch(() => {
      if (stopped) return;
      const snap = call.snapshot();
      if (snap.state.callId && snap.state.phase !== 'idle' && snap.state.phase !== 'ended') {
        call.onSignal({ type: 'error', code: 'target_offline', callId: snap.state.callId });
      }
    });
    return () => {
      stopped = true;
      socket?.close();
    };
  }, [services]);

  const phase = snapshot.state.phase;
  const incoming = phase === 'ringing' && snapshot.state.role === 'callee';
  const calling = phase === 'ringing' && snapshot.state.role === 'caller';
  const live = phase === 'connecting' || phase === 'in-call';
  const showOverlay = incoming || calling || live || phase === 'ended';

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

  return (
    <>
      {!showOverlay && !picker && (
        <button type="button" className="settings-btn settings-btn--primary intercom-launch" onClick={() => { void openPicker(); }}>
          {t('intercom.call')}
        </button>
      )}
      {(showOverlay || picker) && (
        <div className="intercom-overlay" role="dialog" aria-modal="true">
          <div className="intercom-card">
            {picker && !showOverlay && (
              <>
                <h2>{t('intercom.pickRoom')}</h2>
                {roomsNote && <p>{roomsNote}</p>}
                <div className="intercom-rooms">
                  {rooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => {
                        setPicker(false);
                        controller?.place(room.id, room.label);
                      }}
                    >
                      {room.label}
                    </button>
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
            {live && (
              <>
                <h2>{t('intercom.inCall', { name: snapshot.peerLabel })}</h2>
                {!snapshot.cameraEnabled && <p>{t('intercom.cameraOff')}</p>}
                <div className="intercom-stage">
                  <video
                    autoPlay
                    playsInline
                    ref={(node) => {
                      if (node && snapshot.remoteStream) node.srcObject = snapshot.remoteStream;
                    }}
                  />
                  {snapshot.cameraEnabled && snapshot.localStream && snapshot.localStream.getVideoTracks().length > 0 && (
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
                <div className="intercom-actions">
                  <button type="button" className="intercom-quiet" onClick={() => controller?.toggleMute()}>
                    {snapshot.muted ? t('intercom.unmute') : t('intercom.mute')}
                  </button>
                  <button type="button" className="intercom-hangup" onClick={() => controller?.hangup()}>
                    {t('intercom.hangup')}
                  </button>
                </div>
              </>
            )}
            {phase === 'ended' && (
              <>
                <h2>{snapshot.mediaError ? t('intercom.mediaFailed') : t('intercom.ended')}</h2>
                <div className="intercom-actions">
                  <button type="button" className="intercom-quiet" onClick={() => controller?.dismiss()}>
                    {t('intercom.close')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
