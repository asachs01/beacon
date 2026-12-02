import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { VoiceSetupSettings } from './VoiceSetupSettings';

const TOKEN = 'voice-token-value';
const LINE = `beacon_token: "Bearer ${TOKEN}"`;

describe('Voice settings', () => {
  it('masks the token until it is revealed and copies the real secrets line', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        token: TOKEN,
        secretsLine: LINE,
        includeLine: 'intent_script: !include_dir_merge_named custom_intents',
        files: [
          { id: 'sentences-en', filename: 'beacon-en.yaml', destination: 'config/custom_sentences/en/beacon.yaml' },
          { id: 'sentences-de', filename: 'beacon-de.yaml', destination: 'config/custom_sentences/de/beacon.yaml' },
          { id: 'intents', filename: 'beacon-intents.yaml', destination: 'config/custom_intents/beacon.yaml' },
        ],
      }),
    })));

    render(<VoiceSetupSettings />);

    const tokenField = await screen.findByLabelText('Automation token');
    expect(tokenField).toHaveValue('••••••••');
    expect(screen.getByLabelText('secrets.yaml')).toHaveValue('beacon_token: "Bearer ••••••••"');
    expect(document.body.innerHTML).not.toContain(TOKEN);
    const downloads = screen.getAllByRole('link', { name: 'Download' });
    expect(downloads.map((link) => link.getAttribute('href'))).toEqual([
      '/beacon-api/voice-files/sentences-en',
      '/beacon-api/voice-files/sentences-de',
      '/beacon-api/voice-files/intents',
    ]);

    await userEvent.click(screen.getAllByRole('button', { name: 'Copy YAML line' })[0]);
    expect(writeText).toHaveBeenCalledWith(LINE);
    await userEvent.click(screen.getByRole('button', { name: 'Copy token' }));
    expect(writeText).toHaveBeenCalledWith(TOKEN);

    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByLabelText('Automation token')).toHaveValue(TOKEN);
    expect(screen.getByLabelText('secrets.yaml')).toHaveValue(LINE);
  });
});
