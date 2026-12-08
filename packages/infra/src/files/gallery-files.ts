import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { AppError } from '@onart/contracts';

import { makeDiskProbe } from '../disk/disk-probe.ts';
import { makeFreeSpace } from '../disk/free-bytes.ts';
import { OWNED_FOLDER_FILE, ownedFolder } from './owned-folder.ts';
import { renameRetrying } from './rename-retrying.ts';

import type { CheckOptions, CopyOptions, FileMatch, GalleryEntry, GalleryFiles } from '@onart/core';

/** The suffix of a copy in progress; a file of this name in the target is ours and may be overwritten. */
const PART_SUFFIX = '.part';

/** What a file holds, as the move compares it: its size and sha256. */
interface Fingerprint {
  readonly size: number;
  readonly sha256: string;
}

const codeOf = (error: unknown): string | undefined =>
  error instanceof Error && 'code' in error ? String(error.code) : undefined;

const sha256Of = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/** A pass-through stream that takes the size and sha256 of what flows through it. */
const meter = () => {
  const hash = createHash('sha256');
  let size = 0;
  const stream = new Transform({
    transform: (chunk: Buffer, _encoding, done) => {
      hash.update(chunk);
      size += chunk.length;
      done(null, chunk);
    },
  });
  return { stream, result: (): Fingerprint => ({ size, sha256: hash.digest('hex') }) };
};

/** The fingerprint of a file on disk, read in one pass. */
const fingerprintOf = async (path: string, signal?: AbortSignal): Promise<Fingerprint> => {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(path, signal === undefined ? {} : { signal })) {
    hash.update(chunk as Buffer);
    size += (chunk as Buffer).length;
  }
  return { size, sha256: hash.digest('hex') };
};

/** What `source` should become in the target: its text through `rewrite`, or its own bytes. */
const expectedBytes = async (
  source: string,
  rewrite: CopyOptions['rewrite'],
): Promise<Buffer | undefined> =>
  rewrite === undefined ? undefined : Buffer.from(rewrite(await readFile(source, 'utf8')), 'utf8');

/** The fingerprint a file at `target` must have after copying `source`. */
const expectedFingerprint = async (
  source: string,
  rewrite: CopyOptions['rewrite'],
  signal?: AbortSignal,
): Promise<Fingerprint> => {
  const rewritten = await expectedBytes(source, rewrite);
  return rewritten === undefined
    ? fingerprintOf(source, signal)
    : { size: rewritten.length, sha256: sha256Of(rewritten) };
};

const ioError = (error: unknown, path: string): AppError =>
  error instanceof AppError
    ? error
    : new AppError(
        'INTERNAL',
        `File operation failed on ${path}: ${error instanceof Error ? error.message : String(error)}`,
        { details: { path }, cause: error },
      );

/** Lists the files under `root`; folders are walked, links and other kinds are refused. */
const walk = async (
  root: string,
  folder: string,
  into: GalleryEntry[],
  signal: AbortSignal | undefined,
): Promise<void> => {
  const names = await readdir(folder, { withFileTypes: true });
  for (const entry of names) {
    signal?.throwIfAborted();
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      await walk(root, path, into, signal);
    } else if (entry.isFile()) {
      if (entry.name === OWNED_FOLDER_FILE) {
        continue; // the mark of a folder Onart made: a move never carries it, it marks the folder it makes itself
      }
      const info = await stat(path);
      into.push({
        path: path.slice(root.length + 1),
        size: info.size,
        mtimeMs: Math.trunc(info.mtimeMs),
      });
    } else {
      throw new AppError(
        'INVALID_INPUT',
        `${path} is a link or a special file; the gallery move copies plain files only`,
        { details: { path } },
      );
    }
  }
};

/** How a file already at `target` compares with what copying `source` would write there. */
const checkFile = async (
  source: string,
  target: string,
  rewrite?: CopyOptions['rewrite'],
  options: CheckOptions = {},
): Promise<FileMatch> => {
  const found = await lstat(target).catch((error: unknown) => {
    if (codeOf(error) === 'ENOENT' || codeOf(error) === 'ENOTDIR') {
      return undefined;
    }
    throw ioError(error, target);
  });
  if (found === undefined) {
    return 'absent';
  }
  if (!found.isFile()) {
    return 'differs';
  }
  try {
    if (options.sizeOnly === true && rewrite === undefined) {
      return (await lstat(source)).size === found.size ? 'same' : 'differs';
    }
    const expected = await expectedFingerprint(source, rewrite);
    if (expected.size !== found.size) {
      return 'differs';
    }
    return (await fingerprintOf(target)).sha256 === expected.sha256 ? 'same' : 'differs';
  } catch (error) {
    throw ioError(error, source);
  }
};

/** Writes the copy to `part` and returns what it should hold. */
const writePart = async (
  source: string,
  part: string,
  rewrite: CopyOptions['rewrite'],
  signal: AbortSignal,
): Promise<Fingerprint> => {
  const rewritten = await expectedBytes(source, rewrite);
  if (rewritten !== undefined) {
    await writeFile(part, rewritten, { signal });
    return { size: rewritten.length, sha256: sha256Of(rewritten) };
  }
  const taken = meter();
  await pipeline(createReadStream(source), taken.stream, createWriteStream(part), { signal });
  return taken.result();
};

/** One verified copy: through `<target>.part`, checked, renamed; its own `.part` is removed on failure. */
const copyOne = async (
  source: string,
  target: string,
  { rewrite, signal }: CopyOptions,
): Promise<'copied' | 'present'> => {
  const part = `${target}${PART_SUFFIX}`;
  // only a `.part` this call began writing is ours to remove
  let writing = false;
  try {
    const match = await checkFile(source, target, rewrite);
    if (match === 'same') {
      return 'present';
    }
    if (match === 'differs') {
      throw new AppError('CONFLICT', `${target} already holds a different file`, {
        details: { path: target },
      });
    }
    signal.throwIfAborted();
    await mkdir(dirname(target), { recursive: true });
    writing = true;
    const expected = await writePart(source, part, rewrite, signal);
    const copy = await fingerprintOf(part, signal);
    if (copy.size !== expected.size || copy.sha256 !== expected.sha256) {
      throw new AppError('CONFLICT', `The copy of ${source} does not match it (size or sha256)`, {
        details: { path: target },
      });
    }
    await renameRetrying(part, target);
    return 'copied';
  } catch (error) {
    if (writing) {
      await unlink(part).catch(() => undefined);
    }
    if (signal.aborted) {
      throw new AppError('CANCELLED', 'The gallery copy was cancelled', { cause: error });
    }
    throw ioError(error, target);
  }
};

/**
 * core's `GalleryFiles` over node:fs. It only reads the old gallery.
 * A copy goes to `<target>.part`, is checked by size and sha256 against what it should hold (the
 * source's bytes, or a sidecar's rewritten text), and is renamed into place; a failed copy removes
 * its own `.part` and nothing else. A file already in the target is never replaced: it is `same`
 * (skipped) or `differs` (a `CONFLICT`).
 */
export const makeGalleryFiles = (): GalleryFiles => {
  const disk = makeDiskProbe();
  return {
    scan: async (root, signal) => {
      const entries: GalleryEntry[] = [];
      const bare = root.replace(/[\\/]+$/, '');
      try {
        await walk(bare, bare, entries, signal);
      } catch (error) {
        if (codeOf(error) === 'ENOENT') {
          return [];
        }
        throw ioError(error, root);
      }
      return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    },
    ...makeFreeSpace(disk),
    check: checkFile,
    copy: copyOne,
    makeTarget: async (folder) => {
      await ownedFolder(folder).catch((error: unknown) => {
        throw ioError(error, folder);
      });
    },
  };
};
