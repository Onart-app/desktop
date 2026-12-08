import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { clearCopied, makeMoveFolder } from '@onart/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFolderDisk, makeMoveJournal } from './folder-move-files.ts';
import { makeGalleryFiles } from './gallery-files.ts';
import { OWNED_FOLDER_FILE } from './owned-folder.ts';

import type { FolderKindRow } from '@onart/core';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'folder-move-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const put = (path: string, text: string): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
};

/** A models move over real files under the scratch root; `damage` runs between the copy and the clear. */
const moveWith = async (
  damage: (to: string) => void,
  before: (from: string, to: string) => void = () => undefined,
) => {
  const from = join(root, 'old');
  const to = join(root, 'new');
  put(join(from, 'checkpoints', 'a.bin'), 'weights-a');
  put(join(from, 'loras', 'b.bin'), 'weights-b');
  before(from, to);
  let inForce = from;
  const row: FolderKindRow = {
    folder: () => inForce,
    judge: () => undefined,
    busy: () => undefined,
    hold: () => Promise.resolve(() => undefined),
    switchTo: (folder) => {
      inForce = folder;
      damage(folder);
      return Promise.resolve();
    },
  };
  const journal = makeMoveJournal(join(root, 'run', 'folder-move.json'));
  const folders = makeMoveFolder({
    gallery: {
      status: () => ({ state: 'idle' }),
      guard: (work) => work(),
      move: () => Promise.reject(new Error('not here')),
      room: () => Promise.resolve({ bytes: null, free: null }),
      resume: () => Promise.resolve(),
      stop: () => Promise.resolve(),
    },
    rows: { models: row, engine: row },
    files: makeGalleryFiles(),
    disk: makeFolderDisk(),
    journal,
    bus: { publish: () => undefined } as never,
    clock: { now: () => new Date(0) },
  });
  await folders.move({ kind: 'models', to });
  await new Promise<void>((resolve) => {
    const check = (): void => {
      if (folders.status().state === 'moving') {
        setImmediate(check);
      } else {
        resolve();
      }
    };
    check();
  });
  return { from, to, folders, journal };
};

describe('a models move on real files', () => {
  it('deletes each old file whose copy matched and the folders it leaves empty', async () => {
    const t = await moveWith(() => undefined);

    expect(readFileSync(join(t.to, 'loras', 'b.bin'), 'utf8')).toBe('weights-b');
    expect(existsSync(t.from)).toBe(false);
    expect(t.folders.status()).toMatchObject({ state: 'done', stayed: 0, files: 2 });
    expect(await t.journal.read()).toBeUndefined();
  });

  it('leaves the source of a copy that no longer matches, and the folder that holds it', async () => {
    const t = await moveWith((to) => {
      writeFileSync(join(to, 'loras', 'b.bin'), 'weights-X'); // same size, other bytes: only the sha256 tells
    });

    expect(readFileSync(join(t.from, 'loras', 'b.bin'), 'utf8')).toBe('weights-b');
    expect(existsSync(join(t.from, 'checkpoints'))).toBe(false);
    expect(t.folders.status()).toMatchObject({ state: 'done', stayed: 1 });
  });
});

describe('the marker of a folder Onart made, in a models move', () => {
  const marked = (from: string): void => {
    put(join(from, OWNED_FOLDER_FILE), '{"made":"2026-01-01T00:00:00.000Z"}');
    put(join(from, 'loras', OWNED_FOLDER_FILE), '{"made":"2026-01-01T00:00:00.000Z"}');
  };

  it('marks a new target, carries no marker from the old folder, and clears the old one whole', async () => {
    const t = await moveWith(() => undefined, marked);

    const made = JSON.parse(readFileSync(join(t.to, OWNED_FOLDER_FILE), 'utf8')) as {
      made: string;
    };
    expect(made.made).not.toBe('2026-01-01T00:00:00.000Z');
    expect(existsSync(join(t.to, 'loras', OWNED_FOLDER_FILE))).toBe(false);
    expect(existsSync(t.from)).toBe(false);
  });

  it('puts no marker into a target that was there', async () => {
    const t = await moveWith(
      () => undefined,
      (from, to) => {
        marked(from);
        mkdirSync(to);
      },
    );

    expect(existsSync(join(t.to, OWNED_FOLDER_FILE))).toBe(false);
    expect(readFileSync(join(t.to, 'loras', 'b.bin'), 'utf8')).toBe('weights-b');
  });
});

describe('the clear of an old folder holding a junction', () => {
  /** An old folder with one proven copy and a junction to a folder outside it, whose file has a twin under the new folder. */
  const linked = () => {
    const from = join(root, 'old');
    const to = join(root, 'new');
    const outside = join(root, 'outside');
    put(join(from, 'a.png'), 'png-a');
    put(join(to, 'a.png'), 'png-a');
    put(join(outside, 'keep.png'), 'his');
    put(join(to, 'link', 'keep.png'), 'his');
    mkdirSync(join(from, 'empty'));
    symlinkSync(outside, join(from, 'link'), 'junction');
    return { from, to, outside };
  };

  it('never follows it: the scan refuses before any delete', async () => {
    const t = linked();

    await expect(
      clearCopied({ files: makeGalleryFiles(), disk: makeFolderDisk() }, t),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(readFileSync(join(t.outside, 'keep.png'), 'utf8')).toBe('his');
    expect(readFileSync(join(t.from, 'a.png'), 'utf8')).toBe('png-a');
  });

  it('prunes the empty folders below the old folder only, leaving the junction and its target', async () => {
    const t = linked();
    rmSync(join(t.outside, 'keep.png'));

    await makeFolderDisk().removeEmptyFolders(t.from);
    // the old folder itself goes only when it holds nothing: the junction keeps it
    await makeFolderDisk().removeFolder(t.from);
    expect(existsSync(join(t.from, 'empty'))).toBe(false);
    expect(existsSync(join(t.from, 'link'))).toBe(true);
    expect(existsSync(t.outside)).toBe(true);
    expect(existsSync(root)).toBe(true);
  });
});
