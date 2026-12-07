import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeSavedFiles } from './saved-files.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shell-saved-files-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('nodeSavedFiles', () => {
  it('removes a file of 0 bytes and nothing else', async () => {
    const files = nodeSavedFiles();
    const empty = join(dir, 'empty.png');
    const held = join(dir, 'held.png');
    writeFileSync(empty, '');
    writeFileSync(held, 'x');
    expect(await files.removeIfEmpty(empty)).toBe(true);
    expect(await files.removeIfEmpty(held)).toBe(false);
    expect(await files.removeIfEmpty(join(dir, 'missing.png'))).toBe(false);
    expect(await files.removeIfEmpty(dir)).toBe(false);
    expect(readdirSync(dir)).toEqual(['held.png']);
  });
});
