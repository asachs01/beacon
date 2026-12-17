import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MAX_BYTES,
  deleteBackgroundImage,
  readBackgroundImage,
  saveBackgroundImage,
} from '../../lib/background-image.cjs';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

describe('dashboard background image', () => {
  const dirs: string[] = [];

  async function tempDir() {
    const dir = await mkdtemp(path.join(tmpdir(), 'background-image-'));
    dirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('stores, reads and deletes an image', async () => {
    const dir = await tempDir();
    const saved = await saveBackgroundImage(dir, { contentType: 'image/png', data: png.toString('base64') });
    expect(saved.id).toMatch(/^[a-f0-9]{16}$/);
    const file = await readBackgroundImage(dir, saved.id);
    expect(file.contentType).toBe('image/png');
    expect(file.body.equals(png)).toBe(true);
    expect(await deleteBackgroundImage(dir, saved.id)).toBe(true);
    expect(await readBackgroundImage(dir, saved.id)).toBeNull();
    expect(await deleteBackgroundImage(dir, saved.id)).toBe(false);
  });

  it('keeps only the newest image in each orientation', async () => {
    const dir = await tempDir();
    const first = await saveBackgroundImage(dir, { contentType: 'image/png', data: png.toString('base64') });
    expect(first.slot).toBe('landscape');
    const portrait = await saveBackgroundImage(dir, { contentType: 'image/png', data: png.toString('base64'), slot: 'portrait' });
    const second = await saveBackgroundImage(dir, { contentType: 'image/jpeg', data: jpeg.toString('base64'), slot: 'landscape' });
    expect(second.id).not.toBe(first.id);
    expect(await readBackgroundImage(dir, first.id)).toBeNull();
    expect((await readBackgroundImage(dir, second.id)).contentType).toBe('image/jpeg');
    expect((await readBackgroundImage(dir, portrait.id)).contentType).toBe('image/png');
    expect(await readdir(path.join(dir, 'background-image', 'landscape'))).toEqual([`${second.id}.jpg`]);
    expect(await readdir(path.join(dir, 'background-image', 'portrait'))).toEqual([`${portrait.id}.png`]);
    expect(await deleteBackgroundImage(dir, portrait.id)).toBe(true);
    expect(await readBackgroundImage(dir, second.id)).not.toBeNull();
  });

  it('rejects the wrong type, bad data, a bad id and an oversized file', async () => {
    const dir = await tempDir();
    await expect(saveBackgroundImage(dir, { contentType: 'text/plain', data: png.toString('base64') }))
      .rejects.toMatchObject({ status: 415 });
    await expect(saveBackgroundImage(dir, { contentType: 'image/png', data: 'AAAA' }))
      .rejects.toMatchObject({ status: 400 });
    await expect(saveBackgroundImage(dir, { contentType: 'image/jpeg', data: png.toString('base64') }))
      .rejects.toMatchObject({ status: 400 });
    await expect(readBackgroundImage(dir, '../etc/passwd')).rejects.toMatchObject({ status: 400 });
    await expect(saveBackgroundImage(dir, { contentType: 'image/png', data: png.toString('base64'), slot: '../x' }))
      .rejects.toMatchObject({ status: 400 });
    const huge = Buffer.concat([png.subarray(0, 16), Buffer.alloc(MAX_BYTES + 1, 1)]);
    await expect(saveBackgroundImage(dir, { contentType: 'image/png', data: huge.toString('base64') }))
      .rejects.toMatchObject({ status: 413 });
  });

  it('keeps the current image when an upload is rejected', async () => {
    const dir = await tempDir();
    const saved = await saveBackgroundImage(dir, { contentType: 'image/png', data: png.toString('base64') });
    await expect(saveBackgroundImage(dir, { contentType: 'image/png', data: 'AAAA' })).rejects.toBeTruthy();
    expect(await readBackgroundImage(dir, saved.id)).not.toBeNull();
  });
});
