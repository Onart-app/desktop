import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadSharp } from '../../packages/infra/src/files/sharp-resizer.ts';
import { makeSampleImage } from '../../packages/infra/src/files/sample-images.ts';
import { makeThumb, THUMB_LONG_SIDE } from './thumb.ts';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('makeThumb', () => {
  it('shrinks a template picture to a WebP of at most 512 px as base64 and leaves no scratch file', async () => {
    const scratch = await mkdtemp(join(tmpdir(), 'thumb-'));
    dirs.push(scratch);
    const source = join(scratch, 'source.webp');
    await writeFile(source, await makeSampleImage({ format: 'webp', width: 1400, height: 900 }));
    const thumb = await makeThumb(source, scratch);
    expect(thumb.mime).toBe('image/webp');
    const bytes = Buffer.from(thumb.base64, 'base64');
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
    const meta = await (await loadSharp())(bytes).metadata();
    expect(Math.max(meta.width, meta.height)).toBe(THUMB_LONG_SIDE);
    expect(await readdir(scratch)).toEqual(['source.webp']);
  });

  it('never enlarges a small picture', async () => {
    const scratch = await mkdtemp(join(tmpdir(), 'thumb-'));
    dirs.push(scratch);
    const source = join(scratch, 'small.webp');
    await writeFile(source, await makeSampleImage({ format: 'webp', width: 200, height: 100 }));
    const meta = await (
      await loadSharp()
    )(Buffer.from((await makeThumb(source, scratch)).base64, 'base64')).metadata();
    expect([meta.width, meta.height]).toEqual([200, 100]);
  });
});
