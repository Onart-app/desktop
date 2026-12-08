import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeGalleryFiles } from './gallery-files.ts';
import { OWNED_FOLDER_FILE } from './owned-folder.ts';

let dir: string;
let old: string;
let fresh: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-gallery-files-'));
  old = join(dir, 'old');
  fresh = join(dir, 'new');
  mkdirSync(join(old, 'fern', 'woman'), { recursive: true });
  writeFileSync(join(old, 'fern', 'woman', 'a.png'), Buffer.from([1, 2, 3, 4, 5]));
  writeFileSync(join(old, 'fern', 'woman', 'a.json'), '{"files":1}');
  writeFileSync(join(old, 'fern', 'b.png'), 'bbb');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const live = () => ({ signal: new AbortController().signal });

describe('makeGalleryFiles scan', () => {
  it('lists the files under a root, sorted, relative with backslashes', async () => {
    const entries = await makeGalleryFiles().scan(join(old, 'fern'));
    expect(entries.map((entry) => [entry.path, entry.size])).toEqual([
      ['b.png', 3],
      ['woman\\a.json', 11],
      ['woman\\a.png', 5],
    ]);
    expect(entries[0]?.mtimeMs).toBeGreaterThan(0);
  });

  it('never lists the marker of a folder Onart made, and makes a new target marked and an old one not', async () => {
    writeFileSync(join(old, 'fern', OWNED_FOLDER_FILE), '{}');
    const files = makeGalleryFiles();

    expect((await files.scan(join(old, 'fern'))).map((entry) => entry.path)).not.toContain(
      OWNED_FOLDER_FILE,
    );
    await files.makeTarget?.(fresh);
    await files.makeTarget?.(old);

    expect(readdirSync(fresh)).toEqual([OWNED_FOLDER_FILE]);
    expect(readdirSync(old)).toEqual(['fern']);
  });

  it('knows a root that does not exist as empty', async () => {
    expect(await makeGalleryFiles().scan(join(dir, 'nowhere'))).toEqual([]);
  });
});

describe('makeGalleryFiles copy', () => {
  it('copies a file into a new folder, checked, with no .part left, and leaves the source alone', async () => {
    const files = makeGalleryFiles();
    const source = join(old, 'fern', 'woman', 'a.png');
    const target = join(fresh, 'fern', 'woman', 'a.png');

    expect(await files.check(source, target)).toBe('absent');
    expect(await files.copy(source, target, live())).toBe('copied');

    expect([...readFileSync(target)]).toEqual([1, 2, 3, 4, 5]);
    expect(readdirSync(join(fresh, 'fern', 'woman'))).toEqual(['a.png']);
    expect([...readFileSync(source)]).toEqual([1, 2, 3, 4, 5]);
    expect(await files.check(source, target)).toBe('same');
    expect(await files.copy(source, target, live())).toBe('present');
  });

  it('writes the rewritten text of a sidecar and compares against it', async () => {
    const files = makeGalleryFiles();
    const source = join(old, 'fern', 'woman', 'a.json');
    const target = join(fresh, 'a.json');
    const rewrite = (text: string): string => text.replace('1', '2');

    expect(await files.copy(source, target, { ...live(), rewrite })).toBe('copied');

    expect(readFileSync(target, 'utf8')).toBe('{"files":2}');
    expect(await files.check(source, target, rewrite)).toBe('same');
    expect(await files.check(source, target)).toBe('differs');
  });

  it('never replaces a different file: same size or not, it is a conflict', async () => {
    const files = makeGalleryFiles();
    const source = join(old, 'fern', 'b.png');
    mkdirSync(fresh, { recursive: true });
    const target = join(fresh, 'b.png');

    writeFileSync(target, 'ccc');
    expect(await files.check(source, target)).toBe('differs');
    await expect(files.copy(source, target, live())).rejects.toMatchObject({ code: 'CONFLICT' });
    writeFileSync(target, 'longer than the source');
    expect(await files.check(source, target)).toBe('differs');
    expect(readFileSync(target, 'utf8')).toBe('longer than the source');
    mkdirSync(join(fresh, 'dir.png'));
    expect(await files.check(source, join(fresh, 'dir.png'))).toBe('differs');
  });

  it('removes its own .part when the copy fails and leaves earlier copies in place', async () => {
    const files = makeGalleryFiles();
    const first = join(fresh, 'one.png');
    await files.copy(join(old, 'fern', 'b.png'), first, live());
    // a folder where the .part would go makes the second copy fail like a full disk would
    mkdirSync(join(fresh, 'two.png.part'));

    await expect(
      files.copy(join(old, 'fern', 'woman', 'a.png'), join(fresh, 'two.png'), live()),
    ).rejects.toMatchObject({ code: 'INTERNAL' });

    expect(readFileSync(first, 'utf8')).toBe('bbb');
    expect(readdirSync(fresh).sort()).toEqual(['one.png', 'two.png.part']);
    expect(readdirSync(join(fresh, 'two.png.part'))).toEqual([]);
  });

  it('stops at once when aborted and leaves no file behind', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      makeGalleryFiles().copy(join(old, 'fern', 'b.png'), join(fresh, 'b.png'), {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(readdirSync(dir)).toEqual(['old']);
  });

  it('reports a missing source as an error, not a copy', async () => {
    await expect(
      makeGalleryFiles().copy(join(old, 'gone.png'), join(fresh, 'gone.png'), live()),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});

describe('makeGalleryFiles freeBytes', () => {
  it('asks the drive of the nearest existing parent for a folder that does not exist yet', async () => {
    const free = await makeGalleryFiles().freeBytes(join(fresh, 'not', 'yet'));
    expect(free).toBeGreaterThan(0);
  });
});
