import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { emptyFolder } from './empty-folder.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'empty-folder-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('emptying a folder', () => {
  it('removes files and folders with all they hold and keeps the folder itself; a missing folder is empty', async () => {
    mkdirSync(join(dir, 'unpack', 'deep'), { recursive: true });
    writeFileSync(join(dir, 'unpack', 'deep', 'a.tmp'), 'a');
    writeFileSync(join(dir, 'b.tmp'), 'b');

    expect(await emptyFolder(dir)).toBe(2);
    expect(await emptyFolder(join(dir, 'nowhere'))).toBe(0);

    expect(readdirSync(dir)).toEqual([]);
  });

  it('with a moment, removes only what was last written before it', async () => {
    writeFileSync(join(dir, 'old.tmp'), 'o');
    writeFileSync(join(dir, 'new.tmp'), 'n');
    const day = new Date(Date.now() - 2 * 86_400_000);
    utimesSync(join(dir, 'old.tmp'), day, day);

    await emptyFolder(dir, { before: Date.now() - 86_400_000 });

    expect(readdirSync(dir)).toEqual(['new.tmp']);
  });
});
