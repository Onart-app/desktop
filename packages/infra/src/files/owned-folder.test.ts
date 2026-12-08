import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { OWNED_FOLDER_FILE, ownedFolder, rmdirOwned } from './owned-folder.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'owned-folder-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('a folder Onart makes', () => {
  it('is made with the marker in it, and only the folder asked for holds it', async () => {
    const root = join(dir, 'above', 'gallery');

    expect(await ownedFolder(root)).toBe(true);

    const marker = JSON.parse(readFileSync(join(root, OWNED_FOLDER_FILE), 'utf8')) as {
      made: string;
    };
    expect(new Date(marker.made).toISOString()).toBe(marker.made);
    expect(readdirSync(join(dir, 'above'))).toEqual(['gallery']);
  });

  it('is left as it is when it was there: no marker, no change to what it holds', async () => {
    const root = join(dir, 'his');
    mkdirSync(root);
    writeFileSync(join(root, 'a.png'), 'a');

    expect(await ownedFolder(root)).toBe(false);

    expect(readdirSync(root)).toEqual(['a.png']);
  });

  it('with only its marker goes by rmdirOwned; with anything else it stays', async () => {
    const empty = join(dir, 'empty');
    const full = join(dir, 'full');
    await ownedFolder(empty);
    await ownedFolder(full);
    writeFileSync(join(full, 'b.bin'), 'b');

    await rmdirOwned(empty);
    await expect(rmdirOwned(full)).rejects.toThrow();

    expect(existsSync(empty)).toBe(false);
    expect(readdirSync(full).sort()).toEqual([OWNED_FOLDER_FILE, 'b.bin']);
  });
});
