import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PersistentNowPlaying } from './NowPlayingBar';
import type { MediaPlayer } from '../types/music';

function player(state: MediaPlayer['state']): MediaPlayer {
  return {
    entity_id: 'media_player.woonkamer',
    friendly_name: 'Woonkamer',
    state,
    media_title: 'adbreak',
    media_artist: 'Woonkamer',
  };
}

const handlers = {
  onPlay: () => {},
  onPause: () => {},
  onNext: () => {},
  onPrevious: () => {},
  onSetVolume: () => {},
};

describe('PersistentNowPlaying', () => {
  it('hides the bar when Music is switched off, even if a player is playing', () => {
    render(
      <PersistentNowPlaying
        hiddenTabs={['music']}
        activeView="dashboard"
        player={player('playing')}
        {...handlers}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Now Playing' })).toBeNull();
  });

  it('shows the bar on the dashboard when Music is on and a player is playing', () => {
    render(
      <PersistentNowPlaying
        hiddenTabs={[]}
        activeView="calendar"
        player={player('playing')}
        {...handlers}
      />,
    );
    expect(screen.getByRole('region', { name: 'Now Playing' })).toBeInTheDocument();
    expect(screen.getByText('adbreak')).toBeInTheDocument();
  });

  it('stays hidden when Music is on but the player is paused, idle, or missing', () => {
    const { rerender } = render(
      <PersistentNowPlaying
        hiddenTabs={[]}
        activeView="dashboard"
        player={player('paused')}
        {...handlers}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Now Playing' })).toBeNull();

    rerender(
      <PersistentNowPlaying
        hiddenTabs={[]}
        activeView="dashboard"
        player={player('idle')}
        {...handlers}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Now Playing' })).toBeNull();

    rerender(
      <PersistentNowPlaying
        hiddenTabs={[]}
        activeView="dashboard"
        player={null}
        {...handlers}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Now Playing' })).toBeNull();
  });

  it('stays hidden on the Music and Photos views', () => {
    const { rerender } = render(
      <PersistentNowPlaying
        hiddenTabs={[]}
        activeView="music"
        player={player('playing')}
        {...handlers}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Now Playing' })).toBeNull();

    rerender(
      <PersistentNowPlaying
        hiddenTabs={[]}
        activeView="photos"
        player={player('playing')}
        {...handlers}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Now Playing' })).toBeNull();
  });
});
