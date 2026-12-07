import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { IntercomCall, roomsFromDeviceList, type IntercomServices } from './IntercomCall';
import type { IntercomServerMessage } from '../intercom/messages';
import type { SignalingClient } from '../intercom/signaling-client';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);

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

function services(options: {
  onConnect?: (onMessage: (message: IntercomServerMessage) => void) => void;
  getUserMedia?: IntercomServices['getUserMedia'];
  invite?: SignalingClient['invite'];
  accept?: SignalingClient['accept'];
  decline?: SignalingClient['decline'];
  rooms?: Array<{ id: string; label: string }>;
}): IntercomServices {
  return {
    connect(onMessage) {
      options.onConnect?.(onMessage);
      return Promise.resolve(client({
        invite: options.invite,
        accept: options.accept,
        decline: options.decline,
      }));
    },
    createPeer: () => ({
      addStream() {},
      async createOffer() { return 'offer'; },
      async createAnswer() { return 'answer'; },
      async setRemoteDescription() {},
      async addIceCandidate() {},
      onIceCandidate() {},
      onRemoteStream() {},
      close() {},
    }),
    getUserMedia: options.getUserMedia ?? vi.fn(async () => {
      throw new Error('camera should stay closed');
    }),
    loadRooms: async () => options.rooms ?? [],
  };
}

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
    expect(await screen.findByRole('heading', { name: 'Call ended' })).toBeInTheDocument();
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

  it('lists other paired screens and skips tokens and this screen', () => {
    expect(roomsFromDeviceList([
      { id: A, label: 'Kitchen', kind: 'device', current: true },
      { id: B, label: 'Den', kind: 'device', current: false },
      { id: 't'.repeat(32), label: 'Automation', kind: 'token', current: false },
      { id: 'not-a-device', label: 'Bad' },
    ])).toEqual([{ id: B, label: 'Den' }]);
    expect(roomsFromDeviceList(null)).toEqual([]);
  });
});
