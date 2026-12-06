import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSessionStore } from '../../lib/device-sessions.cjs';
import {
  INCLUDE_LINE,
  ensureVoiceAssistToken,
  readVoiceFile,
  voiceSecretsLine,
} from '../../lib/voice-setup.cjs';

describe('voice setup token and files', () => {
  it('keeps the token for a later visit and does not write secrets.yaml', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-voice-setup-'));
    const secretsPath = join(dir, 'secrets.yaml');
    const original = 'other_secret: keep\n';
    await writeFile(secretsPath, original);
    const dataDir = join(dir, 'data');
    const store = createSessionStore({ dataDir });
    await store.load();

    const first = await ensureVoiceAssistToken(store, dataDir);
    const second = await ensureVoiceAssistToken(store, dataDir);

    expect(second.token).toBe(first.token);
    expect(first.secretsLine).toBe(voiceSecretsLine(first.token));
    expect(first.secretsLine).toBe(`beacon_token: "Bearer ${first.token}"`);
    expect(first.includeLine).toBe(INCLUDE_LINE);
    expect(first.files.map((file: { id: string }) => file.id)).toEqual([
      'sentences-en',
      'sentences-de',
      'intents',
    ]);
    expect(await readFile(secretsPath, 'utf8')).toBe(original);

    const stored = JSON.parse(await readFile(join(dataDir, 'voice-assist-token.json'), 'utf8'));
    expect(stored.token).toBe(first.token);
    const sessions = await readFile(join(dataDir, 'device-sessions.json'), 'utf8');
    expect(sessions).not.toContain(first.token);
    expect(store.verify(first.token)?.label).toBe('Home Assistant voice');
  });

  it('mints a new token after the saved session is revoked', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beacon-voice-revoke-'));
    const dataDir = join(dir, 'data');
    const store = createSessionStore({ dataDir });
    await store.load();
    const first = await ensureVoiceAssistToken(store, dataDir);
    const session = store.verify(first.token);
    expect(session).toBeTruthy();
    await store.revoke(session.id);
    const next = await ensureVoiceAssistToken(store, dataDir);
    expect(next.token).not.toBe(first.token);
    expect(store.verify(next.token)?.label).toBe('Home Assistant voice');
  });

  it('returns the shipped sentence and intent files and rejects other ids', () => {
    const english = readVoiceFile('sentences-en');
    const german = readVoiceFile('sentences-de');
    const intents = readVoiceFile('intents');
    expect(english?.filename).toBe('beacon-en.yaml');
    expect(german?.filename).toBe('beacon-de.yaml');
    expect(intents?.filename).toBe('beacon-intents.yaml');
    expect(english?.body.toString('utf8')).toContain('language: en');
    expect(german?.body.toString('utf8')).toContain('language: de');
    expect(german?.body.toString('utf8')).toContain('BeaconShowView');
    expect(intents?.body.toString('utf8')).toContain('BeaconAddItem:');
    expect(readVoiceFile('../secrets.yaml')).toBeNull();
    expect(readVoiceFile('sentences-en/../../secrets.yaml')).toBeNull();
  });
});
