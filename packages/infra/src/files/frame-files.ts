import { randomBytes } from 'node:crypto';
import {
  constants,
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { AppError, sameFolder } from '@onart/contracts';
import { ANONYMOUS_FOLDER, conflictRefusal, isInsideFolder, TRASH_FOLDER } from '@onart/core';

import { growBytes, maskBytes, resampleBytes } from './canvas-image.ts';
import { cropBytes } from './crop-image.ts';
import { ImageRefusal, inspectImage } from './image-inspect.ts';
import { needsConversion, normalizeImage } from './image-normalize.ts';
import { ownedFolder, rmdirOwned } from './owned-folder.ts';
import { renameRetrying, retryingBusy } from './rename-retrying.ts';

import type { FrameFiles } from '@onart/core';

/** The largest image file the studio reads whole (a ref is a few MB; a PNG of 8K ~100 MB). */
const MAX_IMAGE_BYTES = 256 * 1024 * 1024;

const codeOf = (error: unknown): string | undefined =>
  error instanceof Error && 'code' in error ? String(error.code) : undefined;

/** A foreign fs error as an `AppError`: a missing file is `NOT_FOUND`, the rest `INTERNAL`. */
const fsError = (error: unknown, path: string): AppError =>
  codeOf(error) === 'ENOENT'
    ? new AppError('NOT_FOUND', `The file ${path} does not exist`, {
        details: { path },
        cause: error,
      })
    : new AppError(
        'INTERNAL',
        `File operation failed on ${path}: ${error instanceof Error ? error.message : String(error)}`,
        { details: { path }, cause: error },
      );

/** Codes of a path that is not there: a missing file or folder, or a file where a folder was expected. */
const MISSING_CODES: ReadonlySet<string> = new Set(['ENOENT', 'ENOTDIR']);

/**
 * Whether `path` is there. Only a missing path reads as `false`: any other failure (access denied, a disk error) says nothing
 * about the file, so it is thrown rather than read as «absent» (a caller would then move over, skip or forget a file that is there).
 * @throws {AppError} `INTERNAL` for a stat that failed for any other reason.
 */
export const exists = async (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    (error: unknown) => {
      if (MISSING_CODES.has(codeOf(error) ?? '')) {
        return false;
      }
      throw fsError(error, path);
    },
  );

/** The temp name a file is written or copied under before it takes its own: `<name>.<8 hex>.part`, beside it. */
const tempOf = (path: string): string => `${path}.${randomBytes(4).toString('hex')}.part`;

/** A name {@link tempOf} makes: the only files {@link removeTemps} removes. */
const TEMP_NAME = /\.[0-9a-f]{8}\.part$/;

/**
 * `FrameFiles.removeTemps`: removes the files directly in `folder` that carry the studio's temp name, the leftovers of a copy
 * or write a crash cut short. A file that will not go (a scanner holds it) stays for the next start, as nothing names it.
 */
const removeTemps: FrameFiles['removeTemps'] = async (folder) => {
  const entries = await readdir(folder, { withFileTypes: true }).catch((error: unknown) => {
    if (MISSING_CODES.has(codeOf(error) ?? '')) {
      return [];
    }
    throw fsError(error, folder);
  });
  let removed = 0;
  for (const entry of entries) {
    if (entry.isFile() && TEMP_NAME.test(entry.name)) {
      removed += await retryingBusy(() => unlink(join(folder, entry.name))).then(
        () => 1,
        () => 0,
      );
    }
  }
  return removed;
};

/**
 * Writes `path` through a temp name, so a reader never sees half a file. With `existingIsFine`
 * a failed placement onto an existing target counts as done (the temp file is removed).
 */
const placeAtomically = async (
  path: string,
  write: (temp: string) => Promise<void>,
  existingIsFine = false,
): Promise<void> => {
  const temp = tempOf(path);
  try {
    await write(temp);
    await renameRetrying(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    // Content-addressed targets: a parallel placement of the same bytes already won.
    // a stat that fails too must not hide the write's own error
    if (existingIsFine && (await exists(path).catch(() => false))) {
      return;
    }
    throw fsError(error, path);
  }
};

/** Reads a file on disk the way the studio reads a picture: hash, oriented size, alpha (no full decode). */
const inspectFile: FrameFiles['inspect'] = async (path) => {
  const info = await stat(path).catch((error: unknown) => {
    throw fsError(error, path);
  });
  if (!info.isFile() || info.size > MAX_IMAGE_BYTES) {
    throw new AppError('INVALID_INPUT', `${path} is not an image file the studio can read`, {
      details: { path },
    });
  }
  const bytes = await readFile(path).catch((error: unknown) => {
    throw fsError(error, path);
  });
  return inspectImage(bytes, { decode: false }).catch((error: unknown) => {
    if (error instanceof ImageRefusal) {
      throw new AppError('INVALID_INPUT', `${path} is not a readable PNG, JPEG or WebP image`, {
        details: { path },
        cause: error,
      });
    }
    throw error;
  });
};

/** A refusal of an uploaded picture as the API's error: `INVALID_INPUT` with its `reason` in the details; anything else passes. */
const refused = (error: unknown): never => {
  if (error instanceof ImageRefusal) {
    throw new AppError('INVALID_INPUT', `The file is not accepted: ${error.reason}`, {
      details: { reason: error.reason },
      cause: error,
    });
  }
  throw error;
};

/** The first bytes of a file: enough to sniff its format without reading the rest. */
const HEAD_BYTES = 16;

/**
 * The PNG an import stores for the file at `path` when it is a TIFF, an AVIF or a still GIF (`normalizeImage`, the refusals of an upload);
 * `undefined` for any other file, which `inspect` judges as it always did.
 */
const normalizeFile: FrameFiles['normalizeFile'] = async (path) => {
  const handle = await open(path, 'r').catch((error: unknown) => {
    throw fsError(error, path);
  });
  const head = await handle
    .read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
    .then(({ buffer, bytesRead }) => buffer.subarray(0, bytesRead))
    .catch((error: unknown) => {
      throw fsError(error, path);
    })
    .finally(() => handle.close());
  if (!needsConversion(head)) {
    return undefined;
  }
  const { size } = await stat(path).catch((error: unknown) => {
    throw fsError(error, path);
  });
  if (size > MAX_IMAGE_BYTES) {
    throw new AppError('INVALID_INPUT', `${path} is not an image file the studio can read`, {
      details: { reason: 'too-large' },
    });
  }
  const bytes = await readFile(path).catch((error: unknown) => {
    throw fsError(error, path);
  });
  return normalizeImage(bytes).catch(refused);
};

/** Judges uploaded bytes: sniffed, confirmed and fully decoded; a refusal carries its `reason` in the details. */
const inspectUploaded: FrameFiles['inspectBytes'] = (bytes) =>
  inspectImage(bytes, { decode: true }).catch(refused);

/** Brings uploaded bytes to a stored format (a TIFF, an AVIF or a still GIF becomes PNG); a refusal carries its `reason`. */
const normalizeUploaded: FrameFiles['normalizeBytes'] = (bytes) =>
  normalizeImage(bytes).catch(refused);

/** The project's own folder inside its root (`<root>\.onart`: sidecars, refs); a file below it belongs to the root above it. */
const PROJECT_OWN_FOLDER = '.onart';

/** The project folder `path` lies in: the folder above its `.onart` folder, else the folder of the file itself. */
const projectFolderOf = (path: string): string => {
  const folder = dirname(path);
  const parts = folder.split(/[\\/]+/);
  const own = parts.findIndex((part) => part.toLowerCase() === PROJECT_OWN_FOLDER);
  if (own < 1) {
    return folder;
  }
  let root = folder;
  for (let level = parts.length; level > own; level -= 1) {
    root = dirname(root);
  }
  return root;
};

/** The folders a file may lie in without being in a project: the shared trash, and the anonymous session's. */
const NOT_PROJECT_FOLDERS: ReadonlySet<string> = new Set(
  [TRASH_FOLDER, ANONYMOUS_FOLDER].map((name) => name.toLowerCase()),
);

/**
 * Makes the folders `path` is written in; a project folder made now carries the marker, a folder that was there gets none, and
 * neither does the trash or a session's folder (they are no project's).
 */
const makeFoldersOf = async (path: string): Promise<void> => {
  const folder = dirname(path);
  if (!folder.split(/[\\/]+/).some((part) => NOT_PROJECT_FOLDERS.has(part.toLowerCase()))) {
    await ownedFolder(projectFolderOf(path));
  }
  await mkdir(folder, { recursive: true });
};

/** Makes `path`'s folders, then writes it through a temp name (a reader never sees half a file). */
const writeInFolders = async (
  path: string,
  write: (temp: string) => Promise<void>,
): Promise<void> => {
  await makeFoldersOf(path).catch((error: unknown) => {
    throw fsError(error, path);
  });
  await placeAtomically(path, write);
};

/** Gives the checked copy `temp` its final name: a hard link, or on a file system without links a `COPYFILE_EXCL` copy. */
const claimName = async (temp: string, target: string): Promise<void> => {
  const taken = (): AppError =>
    new AppError('CONFLICT', `${target} already exists`, { details: { path: target } });
  try {
    await link(temp, target);
  } catch (error) {
    if (codeOf(error) === 'EEXIST') {
      throw taken();
    }
    try {
      await copyFile(temp, target, constants.COPYFILE_EXCL);
    } catch (copyError) {
      if (codeOf(copyError) === 'EEXIST') {
        throw taken();
      }
      await unlink(target).catch(() => undefined); // not ours when EEXIST (handled above); here a partial copy
      throw copyError;
    }
  }
};

/**
 * `FrameFiles.writeBytes`: writes new bytes to a `.part` beside `path` and claims the final name as a move does ({@link claimName}: a hard
 * link, `EEXIST` is `CONFLICT`), so a name taken between the check and the placement keeps the file that took it. The temp is removed
 * in every case.
 */
const writeNewFile: FrameFiles['writeBytes'] = async (path, bytes) => {
  if (await exists(path)) {
    throw new AppError('CONFLICT', `${path} already exists`, { details: { path } });
  }
  await makeFoldersOf(path).catch((error: unknown) => {
    throw fsError(error, path);
  });
  const temp = tempOf(path);
  try {
    await writeFile(temp, bytes);
    await claimName(temp, path);
  } catch (error) {
    throw error instanceof AppError ? error : fsError(error, path);
  } finally {
    await retryingBusy(() => unlink(temp)).catch(() => undefined); // the name is claimed or the write failed: a temp a scanner holds goes at the next start (`removeTemps`)
  }
};

/**
 * Copies `source` to `target` and refuses a `target` that appears meanwhile. The copy goes to a `.part` beside the target,
 * its size is checked against the source, and only then does the final name get claimed, so a crash or a short copy never
 * leaves a truncated picture under the final name. The temp is removed in every case.
 */
const copyExclusive = async (source: string, target: string): Promise<void> => {
  const temp = tempOf(target);
  try {
    await copyFile(source, temp);
    const [from, copy] = await Promise.all([stat(source), stat(temp)]);
    if (from.size !== copy.size) {
      throw new AppError(
        'INTERNAL',
        `The copy of ${source} is short (${String(copy.size)} of ${String(from.size)} bytes)`,
        { details: { path: target } },
      );
    }
    await claimName(temp, target);
  } catch (error) {
    throw error instanceof AppError ? error : fsError(error, source);
  } finally {
    await retryingBusy(() => unlink(temp)).catch(() => undefined); // gone already, or a scanner's .part: nothing of the frame is lost
  }
};

/**
 * `FrameFiles.moveIn`: moves a file to a target that does not exist, and refuses an existing one in ONE step, so two
 * writers racing for a name (a moved frame and a job's output) cannot overwrite each other, as `rename` would on
 * Windows. A hard link claims the name (`EEXIST` is `CONFLICT`) and the source is unlinked after it; a link that
 * cannot be made (another drive `EXDEV`, a file system without links) falls back to a copy with `COPYFILE_EXCL`
 * and then unlinks the source, ignoring a failure of that last step (the caller warns about the leftover). A source
 * that cannot be unlinked after a link undoes the link and throws, as a failed `rename` would.
 */
const moveWithoutReplacing: FrameFiles['moveIn'] = async (source, target) => {
  if (await exists(target)) {
    throw new AppError('CONFLICT', `${target} already exists`, { details: { path: target } });
  }
  await makeFoldersOf(target).catch((error: unknown) => {
    throw fsError(error, target);
  });
  try {
    await link(source, target);
  } catch (error) {
    if (codeOf(error) === 'EEXIST') {
      throw new AppError('CONFLICT', `${target} already exists`, { details: { path: target } });
    }
    if (codeOf(error) === 'ENOENT') {
      throw fsError(error, source);
    }
    await copyExclusive(source, target);
    await retryingBusy(() => unlink(source)).catch(() => undefined); // the checked copy is in place: a source that stays loses nothing
    return;
  }
  await retryingBusy(() => unlink(source)).catch(async (error: unknown) => {
    await unlink(target).catch(() => undefined);
    throw fsError(error, source);
  });
};

/**
 * `FrameFiles.cropIn`: cuts the box out of `source` into a new PNG at `target` and removes `source`. The cut is written as
 * `writeBytes` writes (a temp name, then the name claimed; an existing target is `CONFLICT` and `source` stays); the source goes as `moveIn` removes its own,
 * and one that will not go stays (the engine's forget step takes it) since the cut is in place.
 */
const cropWithoutReplacing: FrameFiles['cropIn'] = async (source, target, box) => {
  if (await exists(target)) {
    throw new AppError('CONFLICT', `${target} already exists`, { details: { path: target } });
  }
  const bytes = await readFile(source).catch((error: unknown) => {
    throw fsError(error, source);
  });
  await writeNewFile(target, await cropBytes(bytes, box));
  await retryingBusy(() => unlink(source)).catch(() => undefined);
};

/**
 * Whether `path`, once every link on the way is followed, lies where its place below `root` puts it: under `root`'s own real
 * folder. A junction or symbolic link between them sends it elsewhere, and so does a `path` that is not below `root`.
 * @throws {Error} what `realpath` throws (a missing `path` or `root` is `ENOENT`).
 */
const staysInRoot = async (path: string, root: string): Promise<boolean> => {
  const below = relative(resolve(root), resolve(path));
  if (isAbsolute(below) || /^\.\.(\\|$)/.test(below)) {
    return false;
  }
  const [real, realRoot] = await Promise.all([realpath(path), realpath(root)]);
  return sameFolder(real, join(realRoot, below));
};

/** What `makeFrameFiles` may be told. */
export interface FrameFilesOptions {
  /**
   * The folder of the anonymous session (`<dataDir>/anonymous`): `writeText`, the one writer of a sidecar, refuses a path
   * under it, so no writer of sidecars (a move, the data folder's repair, the legacy move) can put a prompt in plain text
   * beside a session's sealed frames. Absent: no guard.
   */
  sealedFolder?: string | undefined;
}

/**
 * core's `FrameFiles` over node:fs and sharp. Reads PNG, JPEG and WebP metadata with
 * sharp (hash, EXIF-oriented size, alpha); `inspectBytes` also decodes the picture once; writes go through a
 * temp name, and a move (`moveIn`) and `writeBytes` refuse an existing target, so a name is never taken over. The
 * one overwrite is the caller's own `writeText` of a sidecar (a move writes the new text over the old sidecar it just
 * moved). The deletions: the source of a cross-drive (or link-less) move once its copy is in place — the engine's
 * output, or the user's own picture when a frame moves between projects —, `remove` (one file, never a folder
 * or a link) and `removeEmptyFolder` (one empty folder, never recursive, never a link, never one a link higher up leads out of
 * the root it is proven below): the user's «delete for good»
 * of frames and projects, whose paths the caller has proven. With `sealedFolder` a `writeText` under the anonymous session's
 * folder is refused (`CONFLICT` `anonymous`): its files are sealed containers, never a plain sidecar.
 */
export const makeFrameFiles = ({ sealedFolder }: FrameFilesOptions = {}): FrameFiles => ({
  inspect: inspectFile,
  inspectBytes: inspectUploaded,
  normalizeBytes: normalizeUploaded,
  normalizeFile,
  writeBytes: writeNewFile,
  exists,
  moveIn: moveWithoutReplacing,
  cropIn: cropWithoutReplacing,
  cropBytes,
  resampleBytes,
  growBytes,
  maskBytes,
  copyIn: async (source, target, options) => {
    const exclusive = options?.failIfExists === true;
    if (!exclusive && (await exists(target))) {
      return;
    }
    await makeFoldersOf(target).catch((error: unknown) => {
      throw fsError(error, target);
    });
    if (exclusive) {
      await copyExclusive(source, target);
      return;
    }
    await placeAtomically(target, (temp) => copyFile(source, temp), true);
  },
  remove: async (path) => {
    try {
      // a link or a folder is not a frame's file: lstat does not follow a link, and unlink would not remove a folder
      if (!(await lstat(path)).isFile()) {
        throw new AppError('INTERNAL', `${path} is not a file, so it is not deleted`, {
          details: { path },
        });
      }
      await retryingBusy(() => unlink(path)); // Defender may hold the file for a moment
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (codeOf(error) !== 'ENOENT') {
        throw fsError(error, path);
      }
    }
  },
  removeEmptyFolder: async (path, root) => {
    try {
      // lstat does not follow a link: a link, a junction or a file is not a folder this may remove
      if (!(await lstat(path)).isDirectory()) {
        return false;
      }
      // a link higher up leads out of the root: the folder is not the root's, though its own name is no link
      if (!(await staysInRoot(path, root))) {
        return false;
      }
      // not recursive: a folder that holds anything but its own marker stays
      await rmdirOwned(path);
      return true;
    } catch (error) {
      if (['ENOENT', 'ENOTEMPTY', 'EEXIST', 'EPERM', 'ENOTDIR'].includes(codeOf(error) ?? '')) {
        return false;
      }
      throw fsError(error, path);
    }
  },
  removeTemps,
  writeText: async (path, text) => {
    if (sealedFolder !== undefined && isInsideFolder(resolve(path), resolve(sealedFolder))) {
      throw conflictRefusal('anonymous', 'No text file is written in the anonymous session', {
        path,
      });
    }
    await writeInFolders(path, (temp) => writeFile(temp, text, 'utf8'));
  },
  readText: (path) => readFile(path, 'utf8').catch(() => undefined),
});
