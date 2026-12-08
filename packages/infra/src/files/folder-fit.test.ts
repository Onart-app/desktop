import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFolderFit } from './folder-fit.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-fit-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeFolderFit', () => {
  it('takes a folder, and one not made yet below a folder that takes files, and leaves nothing behind', async () => {
    const fit = makeFolderFit({ longest: () => Promise.resolve(undefined) });

    expect(await fit(dir)).toBeUndefined();
    expect(await fit(join(dir, 'new', 'deeper'))).toBeUndefined();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('refuses a folder that is a file or lies below one', async () => {
    const fit = makeFolderFit({ longest: () => Promise.resolve(undefined) });
    writeFileSync(join(dir, 'file.txt'), 'x');

    expect(await fit(join(dir, 'file.txt'))).toEqual({ kind: 'not-writable' });
    expect(await fit(join(dir, 'file.txt', 'below'))).toEqual({ kind: 'not-writable' });
  });

  it('refuses a folder longer than the engine allows, with the most it allows, and judges no length where none is known', async () => {
    const limited = makeFolderFit({ longest: () => Promise.resolve(dir.length) });
    const unknown = makeFolderFit({ longest: () => Promise.resolve(undefined) });
    const longer = join(dir, 'a-longer-folder');

    expect(await limited(dir)).toBeUndefined();
    expect(await limited(`${longer}\\`)).toEqual({ kind: 'too-long', max: dir.length });
    expect(await unknown(longer)).toBeUndefined();
  });
});
