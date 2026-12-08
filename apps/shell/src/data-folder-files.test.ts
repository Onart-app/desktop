import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeDataFolderFiles, nodeDataFolderLook } from './data-folder-files.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shell-folder-files-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('nodeDataFolderLook (synchronous: the main script’s first tick)', () => {
  it('reads a file, and answers undefined for one that is not there', () => {
    const look = nodeDataFolderLook();
    writeFileSync(join(dir, 'a.json'), '{"x":1}');
    expect(look.readText(join(dir, 'a.json'))).toBe('{"x":1}');
    expect(look.readText(join(dir, 'missing.json'))).toBeUndefined();
    expect(look.readText(join(dir, 'a.json', 'below-a-file'))).toBeUndefined();
  });

  it('tells a folder from a file and from nothing', () => {
    const look = nodeDataFolderLook();
    writeFileSync(join(dir, 'a.json'), '');
    expect(look.isFolder(dir)).toBe(true);
    expect(look.isFolder(join(dir, 'a.json'))).toBe(false);
    expect(look.isFolder(join(dir, 'nothing'))).toBe(false);
    expect(look.isFile(join(dir, 'a.json'))).toBe(true);
    expect(look.isFile(dir)).toBe(false);
    expect(look.isFile(join(dir, 'nothing'))).toBe(false);
  });

  it('makes a folder and its parents, and leaves an existing one alone', () => {
    const look = nodeDataFolderLook();
    const deep = join(dir, 'a', 'b', 'c');
    look.makeFolder(deep);
    expect(look.isFolder(deep)).toBe(true);
    writeFileSync(join(deep, 'keep.txt'), 'x');
    look.makeFolder(deep);
    expect(readdirSync(deep)).toEqual(['keep.txt']);
  });
});

describe('nodeDataFolderFiles', () => {
  it('makes a folder and its parents, and leaves an existing one alone', async () => {
    const files = nodeDataFolderFiles();
    const deep = join(dir, 'a', 'b', 'c');
    await files.makeFolder(deep);
    writeFileSync(join(deep, 'keep.txt'), 'x');
    await files.makeFolder(deep);
    expect(readdirSync(deep)).toEqual(['keep.txt']);
  });

  it('writes a file whole through a temp file, replacing the old one and leaving no temp behind', async () => {
    const files = nodeDataFolderFiles();
    const target = join(dir, 'onart-data.json');
    await files.writeAtomic(target, 'first');
    await files.writeAtomic(target, 'second');
    expect(readFileSync(target, 'utf8')).toBe('second');
    expect(readdirSync(dir)).toEqual(['onart-data.json']);
  });

  it('keeps the old file whole when the write fails, and cleans its temp file', async () => {
    const files = nodeDataFolderFiles();
    const target = join(dir, 'onart-data.json');
    await files.writeAtomic(target, 'old');
    // A folder where the file should go makes the rename fail, after the temp file was written.
    const blocked = join(dir, 'blocked');
    await files.makeFolder(join(blocked, 'inside'));
    await expect(files.writeAtomic(blocked, 'new')).rejects.toThrow();
    expect(readdirSync(dir).sort()).toEqual(['blocked', 'onart-data.json']);
    expect(readFileSync(target, 'utf8')).toBe('old');
  });

  it('reads a file back, and answers undefined for one that is not there', async () => {
    const files = nodeDataFolderFiles();
    const target = join(dir, 'zoom.json');
    await files.writeAtomic(target, '{"factor":1.25}');
    expect(await files.readText(target)).toBe('{"factor":1.25}');
    expect(await files.readText(join(dir, 'missing.json'))).toBeUndefined();
  });
});
