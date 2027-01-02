import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  STANDALONE_CHORES,
  STANDALONE_MEMBERS,
  pairingCodeFromLog,
  seedStandaloneBombadil,
  seedStandalonePhoto,
} from './bombadil-standalone-seed.mjs';

const { createGooglePhotoCache } = createRequire(import.meta.url)('../lib/google-photos-cache.cjs');

describe('bombadil-standalone-seed', () => {
  it('seeds at least three members each with chores', () => {
    assert.ok(STANDALONE_MEMBERS.length >= 3);
    for (const member of STANDALONE_MEMBERS) {
      const assigned = STANDALONE_CHORES.filter((chore) => (
        Array.isArray(chore.assigned_to) && chore.assigned_to.includes(member.id)
      ));
      assert.ok(assigned.length >= 1, `${member.id} needs a chore`);
    }
  });

  it('parses the pairing code from server logs', () => {
    assert.equal(
      pairingCodeFromLog('Mode: standalone\nBeacon pairing code: 748931\n'),
      '748931',
    );
    assert.equal(pairingCodeFromLog('no code here'), '');
  });

  it('fills the Dashboard task list down to the Quick add button', () => {
    assert.ok(STANDALONE_CHORES.length >= 5);
  });

  it('seeds a photo the server album cache lists', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'bombadil-seed-'));
    try {
      seedStandalonePhoto(dataDir);
      const cache = createGooglePhotoCache({ dataDir: path.join(dataDir, 'photo-cache', 'google') });
      const photos = await cache.listPhotos();
      assert.equal(photos.length, 1);
      const [, hash, file] = photos[0].url.match(/file\/([^/]+)\/([^?]+)/);
      assert.ok(await cache.resolveFile(hash, file));
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('pairs once then PUTs members, chores, checklist, and settings', async () => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method || 'GET', body: init.body || null });
      if (String(url).endsWith('/health')) {
        return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
      }
      if (String(url).endsWith('/beacon-auth/pair')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, token: 'test-token' }),
          text: async () => '',
        };
      }
      if (String(url).includes('/beacon-data/')) {
        return { ok: true, status: 200, json: async () => ({}), text: async () => 'ok' };
      }
      throw new Error(`unexpected fetch ${url}`);
    };

    const result = await seedStandaloneBombadil({
      baseUrl: 'http://127.0.0.1:4174',
      pairingCode: '123456',
      fetchImpl,
    });
    assert.equal(result.token, 'test-token');
    assert.equal(result.memberCount, 3);
    assert.equal(calls.filter((c) => c.url.endsWith('/beacon-auth/pair')).length, 1);
    const puts = calls.filter((c) => c.method === 'PUT').map((c) => c.url.split('/').pop());
    assert.deepEqual(puts.sort(), [
      'beacon-settings',
      'beacon_chores',
      'beacon_family_members',
      'beacon_setup_checklist',
    ].sort());
  });
});
