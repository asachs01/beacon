import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BeaconSettings } from '../../hooks/useSettings';
import { DisplayScreenSaver } from '../ScreenSaver';
import { FocusView } from './FocusView';

const settings = {
  timeFormat: '12h',
  screenSaverEnabled: true,
  screenSaverMode: 'clock',
  screenSaverPhotoFit: 'cover',
  dimTimeout: 1,
  screenSaverTimeout: 1,
  currencySymbol: '$',
  sidebarPosition: 'left',
} as BeaconSettings;

function seed() {
  localStorage.setItem('beacon_family_members', JSON.stringify([{
    id: 'kid-1',
    name: 'Sam',
    avatar: '👦',
    color: '#3b82f6',
    role: 'child',
  }]));
}

async function idleFor(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** The Kid Display branch in App renders FocusView and the shared saver together. */
function KidDisplay({
  enabled = true,
  suppressed = false,
}: {
  enabled?: boolean;
  suppressed?: boolean;
}) {
  const viewSettings = { ...settings, screenSaverEnabled: enabled };
  return (
    <>
      <FocusView memberId="kid-1" settings={viewSettings} onExit={() => {}} />
      <DisplayScreenSaver settings={viewSettings} suppressed={suppressed} />
    </>
  );
}

describe('Kid Display screen saver', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 14, 45, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('mounts ScreenSaver on Kid Display (FocusView) when enabled', async () => {
    seed();
    render(<KidDisplay />);
    expect(screen.getByText('Sam')).toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-dim')).not.toBeInTheDocument();

    await idleFor(60_000);

    expect(screen.getByTestId('screensaver-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('screensaver-overlay')).toHaveAttribute('data-screensaver-mode', 'clock');
  });

  it('does not show the screen saver on Kid Display when it is disabled', async () => {
    seed();
    render(<KidDisplay enabled={false} />);
    expect(screen.getByText('Sam')).toBeInTheDocument();

    await idleFor(120_000);

    expect(screen.queryByTestId('screensaver-overlay')).not.toBeInTheDocument();
    expect(screen.queryByTestId('screensaver-dim')).not.toBeInTheDocument();
  });

  it('mounts that saver in the Kid Display branch with the same hold as the dashboard', () => {
    const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../App.tsx'), 'utf8');
    const branch = app.slice(app.indexOf('if (focusMember)'), app.indexOf('Focus member requested'));
    expect(branch).toContain('<FocusView');
    expect(branch).toContain('<DisplayScreenSaver settings={settings} suppressed={intercomActive || focusSettingsOpen} weatherText={weatherText} />');
    expect(branch).toContain('<IntercomCall onActivityChange={onIntercomActivity} />');
    expect(app).toContain('<DisplayScreenSaver settings={settings} suppressed={intercomActive} weatherText={weatherText} />');
  });
});
