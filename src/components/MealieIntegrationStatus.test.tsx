import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MealieIntegrationStatus } from './MealieIntegrationStatus';

const TOKEN = 'mealie-token-sentinel-do-not-leak';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MealieIntegrationStatus', () => {
  it('shows connection status and never a token field', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        configured: true,
        ok: true,
        lastSyncAt: '2026-12-01T15:04:00.000Z',
        mealie_token: TOKEN,
        mealie_url: `http://mealie.local/${TOKEN}`,
      }),
    })));

    render(<MealieIntegrationStatus />);
    expect(await screen.findByText(/Last sync/)).toBeInTheDocument();
    expect(screen.getByText('Connected', { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/token/i)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it('explains that Mealie is not configured without asking for a token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ configured: false, ok: false, lastSyncAt: null }),
    })));
    render(<MealieIntegrationStatus />);
    expect(await screen.findByText(/Not configured/)).toBeInTheDocument();
    expect(screen.getByText(/mealie_token/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save|connect/i })).not.toBeInTheDocument();
  });

  it('shows the skip-duplicates toggle off by default and reports a change', async () => {
    const user = userEvent.setup();
    const onSkipDuplicatesChange = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ configured: true, ok: true, lastSyncAt: null }),
    })));

    render(
      <MealieIntegrationStatus
        skipDuplicates={false}
        onSkipDuplicatesChange={onSkipDuplicatesChange}
      />,
    );

    const toggle = await screen.findByRole('checkbox', { name: 'Skip duplicate meals' });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    expect(onSkipDuplicatesChange).toHaveBeenCalledWith(true);
  });
});
