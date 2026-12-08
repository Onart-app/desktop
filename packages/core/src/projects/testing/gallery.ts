import { AppError } from '@onart/contracts';

import { isWithinFolder } from '../domain/gallery-paths.ts';

import type { GalleryRebase } from '../domain/gallery-paths.ts';
import type { ProjectId } from '@onart/contracts';
import type {
  CopyOptions,
  FileMatch,
  FramePaths,
  GalleryEntry,
  GalleryFiles,
  GalleryQueue,
  GalleryRelocated,
  GalleryRelocation,
  GalleryStore,
} from '../application/ports.ts';

/** A file of the memory disk: its text and a modified time. */
interface MemoryFile {
  text: string;
  mtimeMs: number;
}

/** A memory disk for the gallery move, with the knobs the tests turn. */
export interface MemoryGalleryFiles extends GalleryFiles {
  /** Every file by lower-case path. */
  readonly disk: Map<string, MemoryFile>;
  /** Free bytes `freeBytes` answers. */
  free: number;
  /** A `copy` whose target path contains this text (lower case) fails with an I/O error. */
  failOn: string | undefined;
  /** The paths `copy` wrote, in order. */
  readonly written: string[];
  /** The folders `makeTarget` was asked to make, in order. */
  readonly made: string[];
  /** The text at a path (any case), or undefined. */
  read(path: string): string | undefined;
  /** Puts a file on the disk. */
  put(path: string, text: string): void;
  /** Takes a file off the disk (a clear of the old folder). */
  remove(path: string): void;
}

const key = (path: string): string => path.replaceAll('/', '\\').toLowerCase();

/** The text a copy of `source` writes: its own, or through `rewrite`. */
const producedText = (
  files: MemoryGalleryFiles,
  source: string,
  rewrite: CopyOptions['rewrite'],
): string => {
  const from = files.disk.get(key(source));
  if (from === undefined) {
    throw new AppError('NOT_FOUND', `${source} does not exist`);
  }
  return rewrite === undefined ? from.text : rewrite(from.text);
};

/** How `target` compares with what copying `source` would write. */
const matchOf = (
  files: MemoryGalleryFiles,
  source: string,
  target: string,
  rewrite: CopyOptions['rewrite'],
): FileMatch => {
  const there = files.disk.get(key(target));
  if (there === undefined) {
    return 'absent';
  }
  return producedText(files, source, rewrite) === there.text ? 'same' : 'differs';
};

/** Why a copy to `target` is refused outright: aborted, or the test asked it to fail. */
const refusal = (
  files: MemoryGalleryFiles,
  target: string,
  signal: AbortSignal,
): AppError | undefined => {
  if (signal.aborted) {
    return new AppError('CANCELLED', 'The copy was cancelled');
  }
  const failing = files.failOn !== undefined && key(target).includes(files.failOn);
  return failing ? new AppError('INTERNAL', `File operation failed on ${target}`) : undefined;
};

/** Builds a memory disk holding `initial` (path → text). */
export const makeMemoryGalleryFiles = (
  initial: Record<string, string> = {},
): MemoryGalleryFiles => {
  const disk = new Map<string, MemoryFile>();
  let clock = 1;
  const put = (path: string, text: string): void => {
    disk.set(key(path), { text, mtimeMs: clock++ });
  };
  for (const [path, text] of Object.entries(initial)) {
    put(path, text);
  }
  const files: MemoryGalleryFiles = {
    disk,
    free: Number.MAX_SAFE_INTEGER,
    failOn: undefined,
    written: [],
    made: [],
    read: (path) => disk.get(key(path))?.text,
    put,
    remove: (path) => {
      disk.delete(key(path));
    },
    scan: (root) => {
      const entries: GalleryEntry[] = [];
      const prefix = `${key(root).replace(/\\+$/, '')}\\`;
      for (const [path, file] of disk) {
        if (path.startsWith(prefix) && isWithinFolder(path, root)) {
          entries.push({
            path: path.slice(prefix.length),
            size: file.text.length,
            mtimeMs: file.mtimeMs,
          });
        }
      }
      return Promise.resolve(entries.sort((a, b) => a.path.localeCompare(b.path)));
    },
    freeBytes: () => Promise.resolve(files.free),
    check: (source, target, rewrite) => Promise.try(() => matchOf(files, source, target, rewrite)),
    copy: (source, target, options) => {
      const problem = refusal(files, target, options.signal);
      if (problem !== undefined) {
        return Promise.reject(problem);
      }
      const match = matchOf(files, source, target, options.rewrite);
      if (match === 'differs') {
        return Promise.reject(new AppError('CONFLICT', `${target} holds something else`));
      }
      if (match === 'same') {
        return Promise.resolve('present');
      }
      put(target, producedText(files, source, options.rewrite));
      files.written.push(target);
      return Promise.resolve('copied');
    },
    makeTarget: (folder) => {
      files.made.push(folder);
      return Promise.resolve();
    },
  };
  return files;
};

/** A recording `GalleryStore`: what it was asked, and a switch that makes it fail. */
export interface MemoryGalleryStore extends GalleryStore {
  readonly calls: GalleryRelocation[];
  /** When set, `relocate` throws it and records nothing (a rolled back transaction). */
  failWith: Error | undefined;
  /** The frame files `framePaths` answers, by project. */
  readonly frames: Map<ProjectId, FramePaths[]>;
  /** The paths rows name besides those the move rewrote (`namedPaths` answers the ones under the folder asked). */
  named: string[];
  /** The mappings `rebaseAll` was given, in order. */
  readonly rebased: GalleryRebase[];
  /** The sidecar paths `rebaseAll` answers. */
  sidecars: readonly string[];
}

/** Builds a `MemoryGalleryStore` that reports `counts` for each relocation. */
export const makeMemoryGalleryStore = (
  counts: Omit<GalleryRelocated, 'projects'> = { frames: 0, assets: 0 },
): MemoryGalleryStore => {
  const store: MemoryGalleryStore = {
    calls: [],
    failWith: undefined,
    frames: new Map(),
    named: [],
    rebased: [],
    sidecars: [],
    framePaths: (projectId) => store.frames.get(projectId) ?? [],
    namedPaths: (folder) => store.named.filter((path) => isWithinFolder(path, folder)),
    relocate: (relocation) => {
      if (store.failWith !== undefined) {
        throw store.failWith;
      }
      store.calls.push(relocation);
      return { projects: relocation.projectIds.length, ...counts };
    },
    rebaseAll: (rebase) => {
      store.rebased.push(rebase);
      return { projects: 0, ...counts, jobs: 0, sidecars: store.sidecars };
    },
  };
  return store;
};

/** A `GalleryQueue` that counts what happens to it. */
export interface MemoryGalleryQueue extends GalleryQueue {
  /** A human line while the test wants the queue busy. */
  busyWith: string | undefined;
  paused: number;
  released: number;
}

/** Builds an idle `MemoryGalleryQueue`. */
export const makeMemoryGalleryQueue = (): MemoryGalleryQueue => {
  const queue: MemoryGalleryQueue = {
    busyWith: undefined,
    paused: 0,
    released: 0,
    busy: () => queue.busyWith,
    pause: () => {
      queue.paused += 1;
      return () => {
        queue.released += 1;
      };
    },
  };
  return queue;
};
