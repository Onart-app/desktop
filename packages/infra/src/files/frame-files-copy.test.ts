import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as FsPromises from 'node:fs/promises';

/** Set by a test: `link` of the source fails like another drive (`EXDEV`); a copy comes out short; a writer wins the name. */
const state = vi.hoisted(() => ({
  crossDriveSource: '',
  shortCopy: false,
  beforeClaim: undefined as (() => void) | undefined,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    link: (from: string, to: string) => {
      if (from === state.crossDriveSource) {
        return Promise.reject(Object.assign(new Error('cross-device link'), { code: 'EXDEV' }));
      }
      if (from.endsWith('.part')) {
        state.beforeClaim?.();
      }
      return real.link(from, to);
    },
    copyFile: async (from: string, to: string, mode?: number) => {
      await real.copyFile(from, to, mode);
      if (state.shortCopy && to.endsWith('.part')) {
        await real.truncate(to, 3);
      }
    },
  };
});

const { makeFrameFiles } = await import('./frame-files.ts');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-move-'));
  state.shortCopy = false;
  state.beforeClaim = undefined;
});
afterEach(() => {
  state.crossDriveSource = '';
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeFrameFiles.moveIn across drives', () => {
  const files = makeFrameFiles();

  it('copies through a checked temp, claims the name and removes the source and the temp', async () => {
    const source = join(dir, 'a.png');
    const target = join(dir, '_trash', 'a.png');
    writeFileSync(source, 'the whole picture');
    state.crossDriveSource = source;

    await files.moveIn(source, target);

    expect(readFileSync(target, 'utf8')).toBe('the whole picture');
    expect(readdirSync(join(dir, '_trash'))).toEqual(['a.png']);
    expect(readdirSync(dir)).toEqual(['_trash']);
  });

  it('keeps the source and puts nothing under the final name when the copy is short', async () => {
    const source = join(dir, 'a.png');
    const target = join(dir, '_trash', 'a.png');
    writeFileSync(source, 'the whole picture');
    state.crossDriveSource = source;
    state.shortCopy = true;

    await expect(files.moveIn(source, target)).rejects.toMatchObject({ code: 'INTERNAL' });

    expect(readFileSync(source, 'utf8')).toBe('the whole picture');
    expect(readdirSync(join(dir, '_trash'))).toEqual([]);
  });

  it('refuses a name taken meanwhile as CONFLICT and leaves it and the source alone', async () => {
    const source = join(dir, 'a.png');
    const target = join(dir, '_trash', 'a.png');
    writeFileSync(source, 'mine');
    state.crossDriveSource = source;
    // the name appears after the up-front check and before the copy claims it: a racing writer
    state.beforeClaim = () => {
      writeFileSync(target, 'theirs');
    };

    await expect(files.moveIn(source, target)).rejects.toMatchObject({ code: 'CONFLICT' });

    expect(readFileSync(target, 'utf8')).toBe('theirs');
    expect(readFileSync(source, 'utf8')).toBe('mine');
    expect(readdirSync(join(dir, '_trash'))).toEqual(['a.png']);
  });
});
