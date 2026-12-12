import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteKidPhoto, readKidPhoto, saveKidPhoto } from '../../lib/kid-photos.cjs';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('kid display photos', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('stores an image and rejects the wrong type or a huge file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kid-photo-'));
    dirs.push(dir);
    const saved = await saveKidPhoto(dir, { contentType: 'image/png', data: png.toString('base64') });
    expect(saved.id).toMatch(/^[a-f0-9]{16}$/);
    const file = await readKidPhoto(dir, saved.id);
    expect(file.contentType).toBe('image/png');
    expect(file.body.equals(png)).toBe(true);
    expect(await deleteKidPhoto(dir, saved.id)).toBe(true);
    expect(await readKidPhoto(dir, saved.id)).toBeNull();

    await expect(saveKidPhoto(dir, { contentType: 'text/plain', data: png.toString('base64') })).rejects.toMatchObject({ status: 415 });
    await expect(saveKidPhoto(dir, { contentType: 'image/png', data: 'AAAA' })).rejects.toMatchObject({ status: 400 });
    await expect(readKidPhoto(dir, '../etc/passwd')).rejects.toMatchObject({ status: 400 });
  });

  it('rejects a file over 700 KB', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kid-photo-'));
    dirs.push(dir);
    const huge = Buffer.concat([png.subarray(0, 16), Buffer.alloc(701 * 1024, 1)]);
    await expect(saveKidPhoto(dir, { contentType: 'image/png', data: huge.toString('base64') })).rejects.toMatchObject({ status: 413 });
    await expect(readFile(path.join(dir, 'kid-photos', 'index.json'), 'utf8')).rejects.toThrow();
  });
});
