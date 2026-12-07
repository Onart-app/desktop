import { readdir, readFile, stat, unlink, utimes } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import { writeAtomic } from '../files/atomic-file.ts';
import { sniffFormat } from '../files/image-inspect.ts';

import type { HubImages, HubImageType } from '@onart/core';

/** A picture key: the first 32 hex of sha256(url). Anything else never becomes a file name. */
const KEY = /^[0-9a-f]{32}$/;

/**
 * The most bytes the previews (three small WebPs of each picture ever shown) may take: a quarter of the originals' cap. A preview
 * is made again from its original when it is asked for after it went, so the bound costs a re-encode, never a fetch the original
 * is still kept for.
 */
const HUB_PREVIEWS_BYTES = 256 * 1024 ** 2;

/** The extensions an original is kept under: its sniffed type, or `bin` for bytes that are no picture. */
const EXTENSIONS = ['png', 'jpeg', 'webp', 'bin'] as const;

/** What `makeHubImageFiles` can be tuned with. */
export interface HubImageFilesOptions {
  /** Originals are trimmed (oldest use first) to at most this many bytes after each put; 1 GiB. */
  originalsCapBytes?: number;
  /** Previews are trimmed (oldest use first) to at most this many bytes after each put of an original; `HUB_PREVIEWS_BYTES`. */
  previewsCapBytes?: number;
}

const checked = (key: string): string => {
  if (!KEY.test(key)) {
    throw new AppError('INVALID_INPUT', `${key} is not a picture key`);
  }
  return key;
};

/** A kept original on disk, as the sweep sees it. */
interface Kept {
  readonly key: string;
  readonly path: string;
  readonly bytes: number;
  readonly usedAt: number;
}

/** Lists the pictures of `dir` (originals or previews; a `.part` temp file is not one); a missing folder is empty. */
async function keptPictures(dir: string): Promise<Kept[]> {
  const names = await readdir(dir).catch(() => [] as string[]);
  const found = await Promise.all(
    names
      .filter((name) => !name.endsWith('.part'))
      .map(async (name) => {
        const path = join(dir, name);
        const info = await stat(path).catch(() => undefined);
        return info === undefined
          ? undefined
          : { key: name.slice(0, 32), path, bytes: info.size, usedAt: info.mtimeMs };
      }),
  );
  return found.filter((entry): entry is Kept => entry !== undefined);
}

/**
 * Deletes the least recently used pictures of `dir` until the rest fit `cap`. Never `spared` (the file just put) and never a
 * key in `busy`; a file that cannot be deleted (open, locked) is skipped and the next oldest goes instead.
 */
async function trimPictures(
  dir: string,
  cap: number,
  spared: string | undefined,
  busy: ReadonlySet<string>,
): Promise<void> {
  const kept = await keptPictures(dir);
  let total = kept.reduce((sum, file) => sum + file.bytes, 0);
  const oldestFirst = kept
    .filter((file) => file.path !== spared)
    .sort((a, b) => a.usedAt - b.usedAt);
  for (const file of oldestFirst) {
    if (total <= cap) {
      return;
    }
    if (busy.has(file.key)) {
      continue;
    }
    const gone = await unlink(file.path).then(
      () => true,
      () => false,
    );
    if (gone) {
      total -= file.bytes;
    }
  }
}

/**
 * core's `HubImages` over `<dir>` (`<data>/cache/hub/images`): `originals/<key>.<ext>` is the picture as
 * Hugging Face sent it, named by what its magic bytes say (`image-inspect.ts`'s `sniffFormat`; `bin` for anything else),
 * and `previews/<key>_<size>.webp` is what the shared sharp resizer writes. A missing file reads as `null`. Every put
 * goes through `.part` and a rename. After each put the originals are trimmed to `originalsCapBytes` (oldest use
 * first, one trim at a time; `readOriginal` and `readPreview` count as a use by setting the mtime), sparing the file just put and the
 * `busy` keys; the previews are trimmed the same way to `previewsCapBytes` in the same pass. A key that is not 32 hex never reaches a path.
 */
export function makeHubImageFiles(dir: string, options: HubImageFilesOptions = {}): HubImages {
  const cap = options.originalsCapBytes ?? 1024 ** 3;
  const previewsCap = options.previewsCapBytes ?? HUB_PREVIEWS_BYTES;
  const originals = join(dir, 'originals');
  const previews = join(dir, 'previews');
  let trimming: Promise<unknown> = Promise.resolve();
  const original = (key: string, extension: string): string =>
    join(originals, `${checked(key)}.${extension}`);
  const preview = (key: string, size: number): string =>
    join(dir, 'previews', `${checked(key)}_${String(size)}.webp`);

  return {
    readPreview: async (key, size) => {
      if (!KEY.test(key)) {
        return null;
      }
      const path = preview(key, size);
      try {
        const bytes = new Uint8Array(await readFile(path));
        const now = new Date();
        await utimes(path, now, now).catch(() => undefined);
        return bytes;
      } catch {
        return null;
      }
    },
    previewTarget: preview,
    readOriginal: async (key) => {
      if (!KEY.test(key)) {
        return null;
      }
      for (const extension of EXTENSIONS) {
        const path = original(key, extension);
        const bytes = await readFile(path).catch(() => undefined);
        if (bytes !== undefined) {
          const now = new Date();
          await utimes(path, now, now).catch(() => undefined);
          const view = new Uint8Array(bytes);
          return { path, bytes: view, type: sniffFormat(view) };
        }
      }
      return null;
    },
    putOriginal: async (key, bytes, busy) => {
      const type: HubImageType | undefined = sniffFormat(bytes);
      const path = original(key, type ?? 'bin');
      await writeAtomic(path, bytes);
      const run = trimming.then(async () => {
        await trimPictures(originals, cap, path, busy);
        await trimPictures(previews, previewsCap, undefined, busy);
      });
      trimming = run.catch(() => undefined);
      await run.catch(() => undefined);
      return { path, type };
    },
  };
}
