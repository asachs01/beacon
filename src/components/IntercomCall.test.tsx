import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { IntercomCall, bottomNavInUse, callSuppressesScreenSaver, intercomEndedMessageKey, kidDisplayActive, remoteStreamHasLiveVideo, roomsFromDeviceList, type IntercomServices } from './IntercomCall';
import { initialCallState, type CallEndReason } from '../intercom/call-state';
import type { IntercomServerMessage } from '../intercom/messages';
import type { SignalingClient } from '../intercom/signaling-client';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const C = 'c'.repeat(32);

function fakeTrack(kind: 'audio' | 'video', extras: Partial<MediaStreamTrack> = {}): MediaStreamTrack {
  return {
    kind,
    enabled: true,
    readyState: 'live',
    stop: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    ...extras,
  } as unknown as MediaStreamTrack;
}

function fakeStream(tracks: MediaStreamTrack[]): MediaStream {
  return {
    id: `stream-${tracks.map((track) => track.kind).join('-') || 'empty'}`,
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter((track) => track.kind === 'audio'),
    getVideoTracks: () => tracks.filter((track) => track.kind === 'video'),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as MediaStream;
}

function client(partial: Partial<SignalingClient> = {}): SignalingClient {
  return {
    connect: async () => {},
    close: () => {},
    deviceId: A,
    stunUrls: [],
    screen: { allowPopIn: false, cameraEnabled: false, kid: false },
    invite: () => true,
    accept: () => true,
    decline: () => true,
    hangup: () => true,
    offer: () => true,
    answer: () => true,
    ice: () => true,
    ...partial,
  };
}

async function flushIntercom() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function services(options: {
  onConnect?: (
    onMessage: (message: IntercomServerMessage) => void,
    onClose?: (info: { code: number; reason: string }) => void,
  ) => void;
  getUserMedia?: IntercomServices['getUserMedia'];
  invite?: SignalingClient['invite'];
  accept?: SignalingClient['accept'];
  decline?: SignalingClient['decline'];
  hangup?: SignalingClient['hangup'];
  rooms?: Array<{ id: string; label: string }>;
  createPeer?: IntercomServices['createPeer'];
  schedule?: IntercomServices['schedule'];
  playChime?: IntercomServices['playChime'];
  openOutgoingPreview?: IntercomServices['openOutgoingPreview'];
}): IntercomServices {
  return {
    connect(onMessage, onClose) {
      options.onConnect?.(onMessage, onClose);
      return Promise.resolve(client({
        ...(options.invite ? { invite: options.invite } : {}),
        ...(options.accept ? { accept: options.accept } : {}),
        ...(options.decline ? { decline: options.decline } : {}),
        ...(options.hangup ? { hangup: options.hangup } : {}),
      }));
    },
    createPeer: options.createPeer ?? (() => ({
      addStream() {},
      addTrack() {},
      async replaceTrack() {},
      async createOffer() { return 'offer'; },
      async createAnswer() { return 'answer'; },
      async setRemoteDescription() {},
      async addIceCandidate() {},
      onIceCandidate() {},
      onRemoteStream() {},
      close() {},
    })),
    schedule: options.schedule,
    playChime: options.playChime,
    openOutgoingPreview: options.openOutgoingPreview,
    getUserMedia: options.getUserMedia ?? vi.fn(async () => {
      throw new Error('camera should stay closed');
    }),
    loadRooms: async () => options.rooms ?? [],
  };
}

describe('screen saver hold', () => {
  it('holds for ringing, connecting, and in-call, and releases when the call ends', () => {
    expect(callSuppressesScreenSaver('idle')).toBe(false);
    expect(callSuppressesScreenSaver('ringing')).toBe(true);
    expect(callSuppressesScreenSaver('connecting')).toBe(true);
    expect(callSuppressesScreenSaver('in-call')).toBe(true);
    expect(callSuppressesScreenSaver('ended')).toBe(false);
  });

  it('reports an incoming call immediately and clears the hold when it ends', async () => {
    const user = userEvent.setup();
    const onActivityChange = vi.fn();
    render(<IntercomCall onActivityChange={onActivityChange} services={services({
      decline: () => true,
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: false, cameraEnabled: false, kid: false },
        });
        onMessage({
          type: 'invite',
          callId: 'call-ring01',
          fromDeviceId: B,
          fromLabel: 'Den',
          dropIn: false,
        });
      },
    })} />);

    expect(await screen.findByRole('heading', { name: 'Den is calling' })).toBeInTheDocument();
    expect(onActivityChange).toHaveBeenCalledWith(true);

    await user.click(screen.getByRole('button', { name: 'Decline' }));
    expect(await screen.findByRole('heading', { name: 'The call was declined.' })).toBeInTheDocument();
    expect(onActivityChange).toHaveBeenLastCalledWith(false);
  });
});

describe('Call screen', () => {
  it('rings with Answer and Decline and leaves the camera closed on Decline', async () => {
    const user = userEvent.setup();
    const getUserMedia = vi.fn();
    const decline = vi.fn(() => true);
    render(<IntercomCall services={services({
      getUserMedia,
      decline,
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: false, cameraEnabled: false, kid: false },
        });
        onMessage({
          type: 'invite',
          callId: 'call-ring01',
          fromDeviceId: B,
          fromLabel: 'Den',
          dropIn: false,
        });
      },
    })} />);

    expect(await screen.findByRole('button', { name: 'Answer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Den is calling' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Decline' }));
    expect(decline).toHaveBeenCalledWith('call-ring01');
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: 'The call was declined.' })).toBeInTheDocument();
  });

  it('opens the microphone only after Answer, and only audio when the camera is off', async () => {
    const user = userEvent.setup();
    const getUserMedia = vi.fn(async () => ({
      getTracks: () => [],
      getAudioTracks: () => [],
      getVideoTracks: () => [],
    }) as unknown as MediaStream);
    const accept = vi.fn(() => true);
    render(<IntercomCall services={services({
      getUserMedia,
      accept,
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: false, cameraEnabled: false, kid: false },
        });
        onMessage({
          type: 'invite',
          callId: 'call-answer1',
          fromDeviceId: B,
          fromLabel: 'Den',
          dropIn: false,
        });
      },
    })} />);

    await screen.findByRole('button', { name: 'Answer' });
    expect(getUserMedia).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Answer' }));
    expect(accept).toHaveBeenCalledWith('call-answer1');
    await vi.waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
    });
  });

  it('places a ringing call to another paired screen', async () => {
    const user = userEvent.setup();
    const invite = vi.fn(() => true);
    const getUserMedia = vi.fn();
    render(<IntercomCall services={services({
      invite,
      getUserMedia,
      rooms: [{ id: B, label: 'Den' }],
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: true, cameraEnabled: true, kid: false },
        });
      },
    })} />);

    await user.click(await screen.findByRole('button', { name: 'Call' }));
    await user.click(await screen.findByRole('button', { name: 'Den' }));
    expect(invite).toHaveBeenCalledWith(expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/), B, false);
    expect(await screen.findByRole('heading', { name: 'Calling Den' })).toBeInTheDocument();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('shows an incoming Pop In and swaps to the camera only after the preview', async () => {
    const user = userEvent.setup();
    const playChime = vi.fn();
    const hangup = vi.fn(() => true);
    const scheduled: Array<{ fn: () => void | Promise<void>; ms: number }> = [];
    const added: MediaStreamTrack[] = [];
    const replaced: MediaStreamTrack[] = [];
    const camera = { kind: 'video', enabled: true, readyState: 'live', stop: vi.fn() } as unknown as MediaStreamTrack;
    const canvas = { kind: 'video', enabled: true, readyState: 'live', stop: vi.fn() } as unknown as MediaStreamTrack;
    const mic = { kind: 'audio', enabled: true, readyState: 'live', stop: vi.fn() } as unknown as MediaStreamTrack;
    const local = {
      getTracks: () => [camera, mic],
      getAudioTracks: () => [mic],
      getVideoTracks: () => [camera],
    } as unknown as MediaStream;
    const remote = { id: 'remote' } as MediaStream;
    render(<IntercomCall services={services({
      playChime,
      hangup,
      schedule(fn, ms) { scheduled.push({ fn, ms }); },
      openOutgoingPreview(track) {
        return {
          track: canvas,
          camera: track,
          mode: 'canvas',
          releasePreview() {},
          stop() { track.stop(); },
        };
      },
      getUserMedia: vi.fn(async () => local),
      createPeer: () => ({
        addStream() {},
        addTrack(track: MediaStreamTrack) { added.push(track); },
        async replaceTrack(track: MediaStreamTrack) { replaced.push(track); },
        async createOffer() { return 'offer'; },
        async createAnswer() { return 'answer'; },
        async setRemoteDescription() {},
        async addIceCandidate() {},
        onIceCandidate() {},
        onRemoteStream(handler) { handler(remote); },
        close() {},
      }),
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: true, cameraEnabled: true, kid: false },
        });
        onMessage({
          type: 'invite',
          callId: 'call-popin1',
          fromDeviceId: B,
          fromLabel: 'Den',
          dropIn: true,
        });
      },
    })} />);

    expect(await screen.findByRole('heading', { name: 'Den is popping in' })).toBeInTheDocument();
    expect(playChime).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Answer' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Camera is live');
    await vi.waitFor(() => expect(added.filter((track) => track.kind === 'video')).toEqual([canvas]));
    expect(added).not.toContain(camera);
    expect(replaced).toEqual([]);
    const shown = await vi.waitFor(() => {
      const node = document.querySelector('.intercom-stage video:not(.intercom-local)') as HTMLVideoElement | null;
      expect(node?.srcObject).toBe(remote);
      return node as HTMLVideoElement;
    });
    expect(shown.style.filter).toBe('');
    expect(scheduled[0]?.ms).toBe(3000);

    await act(async () => {
      await scheduled[0].fn();
    });
    expect(replaced).toEqual([camera]);
    expect(await screen.findByRole('heading', { name: 'In call with Den' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Camera is live');

    await user.click(screen.getByRole('button', { name: 'Hang up' }));
    expect(hangup).toHaveBeenCalledWith('call-popin1');
  });

  it('ends a Pop In during the blurred preview', async () => {
    const user = userEvent.setup();
    const hangup = vi.fn(() => true);
    const scheduled: Array<() => void> = [];
    render(<IntercomCall services={services({
      hangup,
      schedule(fn) { scheduled.push(fn); },
      getUserMedia: vi.fn(async () => ({
        getTracks: () => [{ kind: 'audio', enabled: true, readyState: 'live', stop: vi.fn() }],
        getAudioTracks: () => [{ kind: 'audio', enabled: true, readyState: 'live', stop: vi.fn() }],
        getVideoTracks: () => [],
      }) as unknown as MediaStream),
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: true, cameraEnabled: false, kid: false },
        });
        onMessage({
          type: 'invite',
          callId: 'call-popin1',
          fromDeviceId: B,
          fromLabel: 'Den',
          dropIn: true,
        });
      },
    })} />);

    expect(await screen.findByRole('heading', { name: 'Den is popping in' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hang up' }));
    expect(hangup).toHaveBeenCalledWith('call-popin1');
    expect(await screen.findByRole('heading', { name: 'Call ended' })).toBeInTheDocument();
    scheduled.forEach((fn) => fn());
    expect(screen.queryByRole('heading', { name: 'In call with Den' })).not.toBeInTheDocument();
  });

  it('hides Pop In for a kid screen and when the camera is off', async () => {
    const user = userEvent.setup();
    const invite = vi.fn(() => true);
    const { unmount } = render(<IntercomCall services={services({
      invite,
      rooms: [{ id: B, label: 'Den' }],
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: true, cameraEnabled: true, kid: true },
        });
      },
    })} />);
    await user.click(await screen.findByRole('button', { name: 'Call' }));
    expect(await screen.findByRole('button', { name: 'Den' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pop In/ })).not.toBeInTheDocument();
    unmount();

    render(<IntercomCall services={services({
      invite,
      rooms: [{ id: B, label: 'Den' }],
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: true, cameraEnabled: false, kid: false },
        });
      },
    })} />);
    await user.click(await screen.findByRole('button', { name: 'Call' }));
    expect(await screen.findByRole('button', { name: 'Den' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pop In/ })).not.toBeInTheDocument();
  });

  it('starts a Pop In only from the Pop In button', async () => {
    const user = userEvent.setup();
    const invite = vi.fn(() => true);
    const getUserMedia = vi.fn();
    render(<IntercomCall services={services({
      invite,
      getUserMedia,
      rooms: [{ id: B, label: 'Den' }],
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: true, cameraEnabled: true, kid: false },
        });
      },
    })} />);
    await user.click(await screen.findByRole('button', { name: 'Call' }));
    await user.click(await screen.findByRole('button', { name: 'Pop In Den' }));
    expect(invite).toHaveBeenCalledWith(expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/), B, true);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: 'Calling Den' })).toBeInTheDocument();
  });

  function hello(screen: { allowPopIn: boolean; cameraEnabled: boolean; kid: boolean; showCallButton?: boolean } = {
    allowPopIn: false,
    cameraEnabled: false,
    kid: false,
  }) {
    return {
      type: 'hello' as const,
      deviceId: A,
      label: 'Kitchen',
      stunUrls: [] as string[],
      screen,
    };
  }

  it('hides the Call button when this screen is unpaired or has no other paired screen', async () => {
    const { unmount } = render(<IntercomCall services={services({
      rooms: [{ id: B, label: 'Den' }],
    })} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('button', { name: 'Call' })).not.toBeInTheDocument();
    unmount();

    const loadRooms = vi.fn(async () => [] as Array<{ id: string; label: string }>);
    render(<IntercomCall services={{
      ...services({ onConnect(onMessage) { onMessage(hello()); } }),
      loadRooms,
    }} />);
    await flushIntercom();
    await vi.waitFor(() => expect(loadRooms).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Call' })).not.toBeInTheDocument();
  });

  it('hides the Call button when Show Call button is off and still accepts a call', async () => {
    const user = userEvent.setup();
    const decline = vi.fn(() => true);
    const loadRooms = vi.fn(async () => [{ id: B, label: 'Den' }]);
    let incoming: ((message: IntercomServerMessage) => void) | null = null;
    render(<IntercomCall services={{
      ...services({
        decline,
        onConnect(onMessage) {
          incoming = onMessage;
          onMessage(hello({ allowPopIn: false, cameraEnabled: false, kid: false, showCallButton: false }));
        },
      }),
      loadRooms,
    }} />);
    await flushIntercom();
    await vi.waitFor(() => expect(loadRooms).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Call' })).not.toBeInTheDocument();
    await act(async () => {
      incoming?.({
        type: 'invite',
        callId: 'call-ring01',
        fromDeviceId: B,
        fromLabel: 'Den',
        dropIn: false,
      });
    });
    expect(await screen.findByRole('button', { name: 'Answer' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Decline' }));
    expect(decline).toHaveBeenCalledWith('call-ring01');
  });

  it('shows the Call button when this screen is paired with another screen', async () => {
    render(<IntercomCall services={services({
      rooms: [{ id: B, label: 'Den' }],
      onConnect(onMessage) { onMessage(hello({ allowPopIn: false, cameraEnabled: false, kid: false, showCallButton: true })); },
    })} />);
    const call = await screen.findByRole('button', { name: 'Call' });
    expect(call).toBeInTheDocument();
    expect(call.className).not.toContain('intercom-launch--kid');
    expect(call.querySelector('.intercom-launch-icon')).toBeNull();
  });

  it('enlarges the Kid Display Call button without covering the voice bubbles', async () => {
    render(
      <>
        <div className="focus-view" />
        <IntercomCall services={services({
          rooms: [{ id: B, label: 'Den' }],
          onConnect(onMessage) { onMessage(hello({ allowPopIn: false, cameraEnabled: false, kid: false, showCallButton: true })); },
        })} />
      </>,
    );
    expect(kidDisplayActive()).toBe(true);
    const call = await screen.findByRole('button', { name: 'Call' });
    expect(call.className).toContain('intercom-launch--kid');
    expect(call.className).not.toContain('intercom-launch--docked');
    const icon = call.querySelector('.intercom-launch-icon');
    expect(icon).not.toBeNull();
    expect(icon?.querySelector('svg')).not.toBeNull();
    expect(icon).toHaveAttribute('aria-hidden', 'true');

    const css = readFileSync(join(process.cwd(), 'src/styles/intercom.css'), 'utf8');
    const kid = css.match(/\.intercom-launch\.intercom-launch--kid\s*\{([^}]+)\}/s)?.[1] ?? '';
    expect(kid).toMatch(/min-height:\s*56px/);
    expect(kid).toMatch(/min-width:\s*56px/);
    expect(kid).toMatch(/padding:\s*10px 22px/);
    expect(kid).toMatch(/font-size:\s*1\.2rem/);
    expect(kid).toMatch(/background:\s*var\(--accent,\s*#3b82f6\)/);
    expect(kid).toMatch(/color:\s*var\(--color-on-accent,\s*#fff\)/);
    expect(kid).toMatch(/max-width:\s*calc\(100vw - var\(--fab-left, 16px\) - var\(--voice-assist-cluster-width, var\(--voice-assist-size, 52px\)\)/);
    const iconCss = css.match(/\.intercom-launch\.intercom-launch--kid \.intercom-launch-icon\s*\{([^}]+)\}/s)?.[1] ?? '';
    expect(iconCss).toMatch(/width:\s*28px/);
    expect(iconCss).toMatch(/height:\s*28px/);
    expect(css).toMatch(/@media \(max-width: 420px\)[\s\S]*min-height:\s*56px/);
  });

  it('docks the Call button above the bottom nav so it does not cover Settings', async () => {
    render(
      <div className="beacon beacon--sidebar-bottom">
        <div className="intercom-dock" data-intercom-dock="" />
        <nav className="mobile-tab-bar" aria-label="Main">
          <button type="button">Settings</button>
        </nav>
        <IntercomCall services={services({
          rooms: [{ id: B, label: 'Den' }],
          onConnect(onMessage) { onMessage(hello()); },
        })} />
      </div>,
    );
    await flushIntercom();
    const nav = document.querySelector('.mobile-tab-bar') as HTMLElement;
    const dock = document.querySelector('.intercom-dock') as HTMLElement;
    await vi.waitFor(() => {
      expect(dock.contains(screen.getByRole('button', { name: 'Call' }))).toBe(true);
    });
    const call = screen.getByRole('button', { name: 'Call' });
    expect(nav.contains(call)).toBe(false);
    expect(call.className).toContain('intercom-launch--docked');
    expect(dock.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
  });

  it('does not treat a hidden bottom nav as the layout in use', () => {
    const host = document.createElement('div');
    host.innerHTML = '<div class="beacon beacon--sidebar-left"><nav class="mobile-tab-bar" style="display:none"></nav></div>';
    document.body.append(host);
    expect(bottomNavInUse(document)).toBe(false);
    host.querySelector('.mobile-tab-bar')!.setAttribute('style', 'display:flex');
    expect(bottomNavInUse(document)).toBe(true);
    host.querySelector('.mobile-tab-bar')!.setAttribute('style', 'display:none');
    host.querySelector('.beacon')!.className = 'beacon beacon--sidebar-bottom';
    expect(bottomNavInUse(document)).toBe(true);
    host.querySelector('.beacon')!.className = 'beacon beacon--compact';
    expect(bottomNavInUse(document)).toBe(true);
    host.querySelector('.beacon')!.className = 'beacon beacon--kiosk';
    expect(bottomNavInUse(document)).toBe(false);
    host.remove();
  });

  it('lists other paired screens and skips tokens and this screen', () => {
    expect(roomsFromDeviceList([
      { id: A, label: 'Kitchen', kind: 'device', current: true },
      { id: B, label: 'Den', kind: 'device', current: false },
      { id: 't'.repeat(32), label: 'Automation', kind: 'token', current: false },
      { id: 'not-a-device', label: 'Bad' },
    ])).toEqual([{ id: B, label: 'Den' }]);
    expect(roomsFromDeviceList(null)).toEqual([]);
  });

  it('names each end reason and a non-secure page', () => {
    const key = (endReason: CallEndReason | null, mediaError = false, hasMediaDevices = true) => (
      intercomEndedMessageKey({
        mediaError,
        state: { ...initialCallState(), phase: 'ended', endReason },
      }, hasMediaDevices)
    );
    expect(key('unavailable')).toBe('intercom.unavailable');
    expect(key('busy')).toBe('intercom.busy');
    expect(key('camera_off')).toBe('intercom.rejectedCamera');
    expect(key('timeout')).toBe('intercom.timeout');
    expect(key('decline')).toBe('intercom.declined');
    expect(key('disconnect')).toBe('intercom.disconnected');
    expect(key('rejected')).toBe('intercom.rejected');
    expect(key('hangup')).toBe('intercom.ended');
    expect(key(null, true, true)).toBe('intercom.mediaFailed');
    expect(key(null, true, false)).toBe('intercom.insecureContext');
  });

  it('does not stay on Calling when invite returns false', async () => {
    const user = userEvent.setup();
    const invite = vi.fn(() => false);
    render(<IntercomCall services={services({
      invite,
      rooms: [{ id: B, label: 'Den' }],
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: false, cameraEnabled: false, kid: false },
        });
      },
    })} />);
    await user.click(await screen.findByRole('button', { name: 'Call' }));
    await user.click(await screen.findByRole('button', { name: 'Den' }));
    expect(invite).toHaveBeenCalled();
    expect(await screen.findByRole('heading', {
      name: 'This display is not connected, or that screen is offline.',
    })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Calling Den' })).not.toBeInTheDocument();
  });

  it('reconnects the signaling socket after it closes', async () => {
    vi.useFakeTimers();
    try {
      let connects = 0;
      const closes: Array<(info: { code: number; reason: string }) => void> = [];
      render(<IntercomCall services={services({
        onConnect(onMessage, onClose) {
          connects += 1;
          if (onClose) closes.push(onClose);
          onMessage({
            type: 'hello',
            deviceId: A,
            label: 'Kitchen',
            stunUrls: [],
            screen: { allowPopIn: false, cameraEnabled: false, kid: false },
          });
        },
      })} />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(connects).toBe(1);
      const close = closes.at(-1);
      if (!close) throw new Error('socket close was not wired');
      act(() => { close({ code: 1006, reason: '' }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(999); });
      expect(connects).toBe(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(connects).toBe(2);

      act(() => { closes.at(-1)?.({ code: 4001, reason: 'not_a_device' }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(connects).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reconnects when the page becomes visible or the browser comes online', async () => {
    let connects = 0;
    const closes: Array<(info: { code: number; reason: string }) => void> = [];
    render(<IntercomCall services={services({
      onConnect(onMessage, onClose) {
        connects += 1;
        if (onClose) closes.push(onClose);
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: false, cameraEnabled: false, kid: false },
        });
      },
    })} />);
    await flushIntercom();
    expect(connects).toBe(1);
    act(() => { closes.at(-1)?.({ code: 1006, reason: '' }); });
    act(() => { window.dispatchEvent(new Event('online')); });
    await flushIntercom();
    expect(connects).toBe(2);
    act(() => { closes.at(-1)?.({ code: 1006, reason: '' }); });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await flushIntercom();
    expect(connects).toBe(3);
  });

  it('does not reconnect after the call screen unmounts', async () => {
    vi.useFakeTimers();
    try {
      let connects = 0;
      const closes: Array<(info: { code: number; reason: string }) => void> = [];
      const view = render(<IntercomCall services={services({
        onConnect(_onMessage, onClose) {
          connects += 1;
          if (onClose) closes.push(onClose);
        },
      })} />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      const close = closes.at(-1);
      view.unmount();
      act(() => { close?.({ code: 1006, reason: '' }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(connects).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  async function answerIntoCall(options: {
    cameraEnabled: boolean;
    remote: MediaStream;
    local?: MediaStream;
  }) {
    const user = userEvent.setup();
    let incoming: ((message: IntercomServerMessage) => void) | null = null;
    const local = options.local ?? fakeStream([fakeTrack('audio')]);
    render(<IntercomCall services={services({
      accept: () => true,
      getUserMedia: vi.fn(async () => local),
      createPeer: () => ({
        addStream() {},
        addTrack() {},
        async replaceTrack() {},
        async createOffer() { return 'offer'; },
        async createAnswer() { return 'answer'; },
        async setRemoteDescription() {},
        async addIceCandidate() {},
        onIceCandidate() {},
        onRemoteStream(handler) { handler(options.remote); },
        close() {},
      }),
      onConnect(onMessage) {
        incoming = onMessage;
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: false, cameraEnabled: options.cameraEnabled, kid: false },
        });
        onMessage({
          type: 'invite',
          callId: 'call-live01',
          fromDeviceId: B,
          fromLabel: 'Den',
          dropIn: false,
        });
      },
    })} />);
    await user.click(await screen.findByRole('button', { name: 'Answer' }));
    await act(async () => {
      incoming?.({
        type: 'offer',
        callId: 'call-live01',
        fromDeviceId: B,
        sdp: 'v=0',
      });
    });
    expect(await screen.findByRole('heading', { name: 'In call with Den' })).toBeInTheDocument();
  }

  it('treats a remote stream as live video only when a track is live and enabled', () => {
    expect(remoteStreamHasLiveVideo(null)).toBe(false);
    expect(remoteStreamHasLiveVideo(fakeStream([fakeTrack('audio')]))).toBe(false);
    expect(remoteStreamHasLiveVideo(fakeStream([
      fakeTrack('video', { enabled: false }),
    ]))).toBe(false);
    expect(remoteStreamHasLiveVideo(fakeStream([
      fakeTrack('video', { readyState: 'ended' }),
    ]))).toBe(false);
    expect(remoteStreamHasLiveVideo(fakeStream([fakeTrack('video')]))).toBe(true);
  });

  it('renders an active call as a full-screen FaceTime container', async () => {
    await answerIntoCall({
      cameraEnabled: false,
      remote: fakeStream([fakeTrack('audio')]),
    });
    const overlay = document.querySelector('.intercom-overlay');
    const call = document.querySelector('[data-intercom-call="fullscreen"]');
    expect(overlay?.className).toContain('intercom-overlay--call');
    expect(call).not.toBeNull();
    expect(call?.className).toContain('intercom-call');
    expect(document.querySelector('.intercom-card')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mute' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hang up' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Camera off' })).not.toBeInTheDocument();

    const css = readFileSync(join(process.cwd(), 'src/styles/intercom.css'), 'utf8');
    const callCss = css.match(/\.intercom-call\s*\{([^}]+)\}/s)?.[1] ?? '';
    expect(callCss).toMatch(/position:\s*fixed/);
    expect(callCss).toMatch(/top:\s*0/);
    expect(callCss).toMatch(/right:\s*0/);
    expect(callCss).toMatch(/bottom:\s*0/);
    expect(callCss).toMatch(/left:\s*0/);
    expect(callCss).toMatch(/width:\s*100vw/);
    expect(callCss).toMatch(/height:\s*100vh/);
    expect(css).not.toMatch(/^\s*inset\s*:/m);
    const controlCss = css.match(/\.intercom-call-controls button\s*\{([^}]+)\}/s)?.[1] ?? '';
    expect(controlCss).toMatch(/min-height:\s*56px/);
  });

  it('keeps an audio-only remote stream playing without showing a video box', async () => {
    const remote = fakeStream([fakeTrack('audio')]);
    await answerIntoCall({ cameraEnabled: false, remote });

    expect(document.querySelector('.intercom-audio-stage')).not.toBeNull();
    expect(screen.getAllByText('Camera is off. This call is audio only.').length).toBeGreaterThan(0);
    const remoteVideo = document.querySelector('video.intercom-remote') as HTMLVideoElement | null;
    expect(remoteVideo).not.toBeNull();
    expect(remoteVideo?.className).toContain('intercom-remote--hidden');
    expect(remoteVideo?.srcObject).toBe(remote);
    expect(document.querySelector('.intercom-stage--audio')).not.toBeNull();
    expect(document.querySelector('video.intercom-local')).toBeNull();

    const css = readFileSync(join(process.cwd(), 'src/styles/intercom.css'), 'utf8');
    const hidden = css.match(/\.intercom-remote--hidden\s*\{([^}]+)\}/s)?.[1] ?? '';
    expect(hidden).toMatch(/width:\s*1px/);
    expect(hidden).toMatch(/height:\s*1px/);
    expect(hidden).toMatch(/opacity:\s*0/);
    expect(hidden).toMatch(/pointer-events:\s*none/);
  });

  it('shows Audio only when this camera is on but the remote stream has no video', async () => {
    await answerIntoCall({
      cameraEnabled: true,
      remote: fakeStream([fakeTrack('audio')]),
      local: fakeStream([fakeTrack('audio'), fakeTrack('video')]),
    });
    expect(screen.getAllByText('Audio only').length).toBeGreaterThan(0);
    expect(document.querySelector('.intercom-audio-stage')).not.toBeNull();
    expect(document.querySelector('video.intercom-local')).not.toBeNull();
  });

  it('renders a full-screen remote video stage and local PiP when the camera is live', async () => {
    const remote = fakeStream([fakeTrack('audio'), fakeTrack('video')]);
    const local = fakeStream([fakeTrack('audio'), fakeTrack('video')]);
    await answerIntoCall({ cameraEnabled: true, remote, local });

    expect(document.querySelector('.intercom-audio-stage')).toBeNull();
    expect(document.querySelector('.intercom-stage--audio')).toBeNull();
    const remoteVideo = document.querySelector('video.intercom-remote') as HTMLVideoElement | null;
    expect(remoteVideo).not.toBeNull();
    expect(remoteVideo?.className).not.toContain('intercom-remote--hidden');
    expect(remoteVideo?.srcObject).toBe(remote);
    const localVideo = document.querySelector('video.intercom-local') as HTMLVideoElement | null;
    expect(localVideo).not.toBeNull();
    expect(localVideo?.srcObject).toBe(local);
    expect(screen.getByRole('status')).toHaveTextContent('Camera is live');
    expect(screen.getByRole('button', { name: 'Camera off' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mute' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hang up' })).toBeInTheDocument();

    const css = readFileSync(join(process.cwd(), 'src/styles/intercom.css'), 'utf8');
    const remoteCss = css.match(/\.intercom-remote\s*\{([^}]+)\}/s)?.[1] ?? '';
    expect(remoteCss).toMatch(/width:\s*100%/);
    expect(remoteCss).toMatch(/height:\s*100%/);
    expect(remoteCss).toMatch(/object-fit:\s*cover/);
    const pip = css.match(/\.intercom-local\s*\{([^}]+)\}/s)?.[1] ?? '';
    expect(pip).toMatch(/position:\s*absolute/);
    expect(pip).toMatch(/border-radius:\s*16px/);
  });

  it('requests video on Answer when the camera default is on', async () => {
    const user = userEvent.setup();
    const getUserMedia = vi.fn(async () => fakeStream([fakeTrack('audio'), fakeTrack('video')]));
    render(<IntercomCall services={services({
      accept: () => true,
      getUserMedia,
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: false, cameraEnabled: true, kid: false },
        });
        onMessage({
          type: 'invite',
          callId: 'call-answer1',
          fromDeviceId: B,
          fromLabel: 'Den',
          dropIn: false,
        });
      },
    })} />);
    await user.click(await screen.findByRole('button', { name: 'Answer' }));
    await vi.waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: { facingMode: 'user' } });
    });
  });

  it('toggles the in-call camera button and hides the local PiP', async () => {
    const user = userEvent.setup();
    const remote = fakeStream([fakeTrack('audio'), fakeTrack('video')]);
    const local = fakeStream([fakeTrack('audio'), fakeTrack('video')]);
    await answerIntoCall({ cameraEnabled: true, remote, local });
    expect(document.querySelector('video.intercom-local')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Camera off' }));
    expect(local.getVideoTracks()[0]?.enabled).toBe(false);
    expect(document.querySelector('video.intercom-local')).toBeNull();
    expect(screen.getByRole('button', { name: 'Camera on' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Camera on' }));
    expect(local.getVideoTracks()[0]?.enabled).toBe(true);
    expect(document.querySelector('video.intercom-local')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Camera off' })).toBeInTheDocument();
  });
});

describe('multi-room Call picker and mesh stage', () => {
  it('selects multiple rooms and places a multi-room call', async () => {
    const user = userEvent.setup();
    const invite = vi.fn(() => true);
    const hangup = vi.fn(() => true);
    render(<IntercomCall services={services({
      invite,
      hangup,
      rooms: [
        { id: B, label: 'Den' },
        { id: C, label: 'Hall' },
      ],
      getUserMedia: vi.fn(async () => fakeStream([fakeTrack('audio'), fakeTrack('video')])),
      onConnect(onMessage) {
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: true, cameraEnabled: true, kid: false },
        });
      },
    })} />);

    await user.click(await screen.findByRole('button', { name: 'Call' }));
    expect(await screen.findByRole('heading', { name: 'Call a screen' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select Den' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Hall' }));
    await user.click(screen.getByRole('button', { name: 'Call selected' }));
    expect(invite).toHaveBeenCalledTimes(2);
    expect(invite.mock.calls.map((call) => call[1]).sort()).toEqual([B, C].sort());
    expect(await screen.findByRole('heading', { name: 'Calling Den, Hall' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hang up all' })).toBeInTheDocument();
  });

  it('shows an All rooms shortcut and a multi-tile stage once rooms connect', async () => {
    const user = userEvent.setup();
    const invite = vi.fn(() => true);
    const hangup = vi.fn(() => true);
    let deliver: ((message: IntercomServerMessage) => void) | null = null;
    render(<IntercomCall services={services({
      invite,
      hangup,
      rooms: [
        { id: B, label: 'Den' },
        { id: C, label: 'Hall' },
      ],
      getUserMedia: vi.fn(async () => fakeStream([fakeTrack('audio'), fakeTrack('video')])),
      createPeer: () => {
        let emitRemote: ((stream: MediaStream) => void) | null = null;
        return {
          addStream() {},
          addTrack() {},
          async replaceTrack() {},
          async createOffer() { return 'offer'; },
          async createAnswer() { return 'answer'; },
          async setRemoteDescription() {},
          async addIceCandidate() {},
          onIceCandidate() {},
          onRemoteStream(handler) {
            emitRemote = handler;
          },
          close() {},
          // test helper: not part of CallPeer
          emit(stream: MediaStream) { emitRemote?.(stream); },
        };
      },
      onConnect(onMessage) {
        deliver = onMessage;
        onMessage({
          type: 'hello',
          deviceId: A,
          label: 'Kitchen',
          stunUrls: [],
          screen: { allowPopIn: true, cameraEnabled: true, kid: false },
        });
      },
    })} />);

    await user.click(await screen.findByRole('button', { name: 'Call' }));
    await user.click(await screen.findByRole('button', { name: 'All rooms' }));
    expect(screen.getByRole('checkbox', { name: 'Select Den' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select Hall' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Call selected' }));

    const callIds = invite.mock.calls.map((call) => call[0] as string);
    expect(callIds).toHaveLength(2);
    await act(async () => {
      for (let i = 0; i < callIds.length; i += 1) {
        const callId = callIds[i];
        deliver?.({
          type: 'accept',
          callId,
          fromDeviceId: i === 0 ? B : C,
          dropIn: false,
        });
      }
      await flushIntercom();
    });

    expect(await screen.findByRole('heading', { name: /In call with/ })).toBeInTheDocument();
    expect(document.querySelector('[data-intercom-mesh]')).not.toBeNull();
    expect(document.querySelectorAll('[data-intercom-tile]').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: 'Hang up all' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Disconnect' }).length).toBeGreaterThanOrEqual(1);

    const css = readFileSync(join(process.cwd(), 'src/styles/intercom.css'), 'utf8');
    expect(css).toMatch(/\.intercom-stage--tiles-2/);
    expect(css).toMatch(/\.intercom-tile\s*\{/);
  });
});
