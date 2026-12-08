import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFrameFiles } from './frame-files.ts';
import { OWNED_FOLDER_FILE } from './owned-folder.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'frame-files-owned-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('the project folder a frame is written into', () => {
  it('holds the marker when the write made it, and its sidecar folder holds none', async () => {
    const files = makeFrameFiles();
    const root = join(dir, 'gallery', 'sky');

    await files.writeBytes(join(root, 'a.png'), Buffer.from('a'));
    await files.writeText(join(root, '.onart', 'a.json'), '{}');

    expect(readdirSync(root).sort()).toEqual(['.onart', OWNED_FOLDER_FILE, 'a.png']);
    expect(readdirSync(join(root, '.onart'))).toEqual(['a.json']);
    expect(readdirSync(join(dir, 'gallery'))).toEqual(['sky']);
  });

  it('is left unmarked when it was there: his folder gets no marker', async () => {
    const files = makeFrameFiles();
    const root = join(dir, 'his');
    mkdirSync(root);
    writeFileSync(join(root, 'mine.png'), 'm');
    const source = join(dir, 'source.png');
    writeFileSync(source, 's');

    await files.copyIn(source, join(root, 'copy.png'));
    await files.moveIn(join(dir, 'source.png'), join(root, 'moved.png'));

    expect(readdirSync(root).sort()).toEqual(['copy.png', 'mine.png', 'moved.png']);
  });

  it('goes with its marker when nothing else is in it (the delete of an empty project)', async () => {
    const files = makeFrameFiles();
    const root = join(dir, 'gallery', 'empty');
    await files.writeBytes(join(root, 'a.png'), Buffer.from('a'));
    await files.remove(join(root, 'a.png'));

    expect(await files.removeEmptyFolder(root, join(dir, 'gallery'))).toBe(true);

    expect(existsSync(root)).toBe(false);
  });
});
