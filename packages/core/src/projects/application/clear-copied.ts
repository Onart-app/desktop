import { normalizePath } from '@onart/contracts';

import {
  isWithinFolder,
  joinPath,
  makeGalleryRebase,
  rewriteFor,
} from '../domain/gallery-paths.ts';
import { TRASH_FOLDER } from '../domain/project.ts';

import type { Project } from '@onart/contracts';
import type { Ends, FolderDisk, MoveJournal } from '../../folders/index.ts';
import type { CopyOptions, GalleryFiles, GalleryStore } from './ports.ts';

/** What narrows a clear: how a file's copy was written, which files are never deleted, and the studio's stop. */
export interface ClearOptions {
  /** The rewrite the copy of the file at this relative path went through (a sidecar's `files` follow the move); none for a plain file. */
  readonly rewrite?: ((relative: string) => CopyOptions['rewrite']) | undefined;
  /** Whether the file at this path stays whatever its copy is (a row names it, or the move never copied it). */
  readonly keep?: ((source: string) => boolean) | undefined;
  /** Stops the clear between two files. */
  readonly signal?: AbortSignal | undefined;
}

/**
 * Deletes each file of `from` whose copy at the same relative path under `to` matches it by size and sha256 (a rewritten file
 * against its rewrite), then the folders that are left empty. A file `keep` names, a file the move did not copy, or whose copy
 * differs, stays. Answers how many files stayed.
 */
export const clearCopied = async (
  deps: { files: GalleryFiles; disk: FolderDisk },
  { from, to }: Ends,
  options: ClearOptions = {},
): Promise<number> => {
  let stayed = 0;
  for (const entry of await deps.files.scan(from, options.signal)) {
    options.signal?.throwIfAborted();
    const source = joinPath(from, entry.path);
    const proven =
      options.keep?.(source) !== true &&
      (await deps.files.check(source, joinPath(to, entry.path), options.rewrite?.(entry.path))) ===
        'same';
    if (proven) {
      await deps.disk.remove(source);
    } else {
      stayed += 1;
    }
  }
  await deps.disk.removeEmptyFolders(from);
  return stayed;
};

/** What a gallery move copied out of its old folder: the roots it walked and their files, as {@link normalizePath} keys. */
export interface GalleryCopied {
  readonly roots: readonly string[];
  readonly files: ReadonlySet<string>;
}

/** What a move's plan copies: the roots it scanned and the source of each file it copies. */
export const copiedOf = (plan: {
  readonly scans: ReadonlyMap<string, unknown>;
  readonly items: readonly { readonly source: string }[];
}): GalleryCopied => ({
  roots: [...plan.scans.keys()],
  files: new Set(plan.items.map((item) => normalizePath(item.source))),
});

/** The folder that holds `path`. */
const parentOf = (path: string): string => path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '');

/** Removes each folder between `root` and `from` (`from` included) that the clear left with nothing in it, bottom up. */
const removeEmptyParents = async (disk: FolderDisk, root: string, from: string): Promise<void> => {
  let below = root;
  // a drive's root has no parent: the walk ends there
  for (let folder = parentOf(root); folder !== below && isWithinFolder(folder, from);) {
    await disk.removeFolder(folder);
    [below, folder] = [folder, parentOf(folder)];
  }
};

/** The roots of `roots` that no other one holds, each once: a nested root's files are walked once. */
const outermost = (roots: readonly string[]): string[] => {
  const unique = [...new Map(roots.map((root) => [normalizePath(root), root])).values()];
  return unique.filter(
    (root) => !unique.some((other) => other !== root && isWithinFolder(root, other)),
  );
};

/**
 * What a gallery move copied, as the database tells it at a restart: the old place of each of `projects` whose output root now
 * lies in `to` (its root under `from`, by the same relative path) and the gallery's shared trash, with the files they hold.
 */
const copiedBefore = async (
  files: GalleryFiles,
  projects: readonly Project[],
  { from, to }: Ends,
): Promise<GalleryCopied> => {
  const back = makeGalleryRebase(to, from);
  const roots = outermost([
    joinPath(from, TRASH_FOLDER),
    ...projects.flatMap((project) => back(project.outputRoot.win) ?? []),
  ]);
  const copied = new Set<string>();
  for (const root of roots) {
    for (const entry of await files.scan(root)) {
      copied.add(normalizePath(joinPath(root, entry.path)));
    }
  }
  return { roots, files: copied };
};

/**
 * The clear of a gallery's old folder after its rows switched: {@link clearCopied} over each root the move copied and its place
 * under `to`, where a sidecar is compared with its rewrite, a file a row still names stays, and so does a file outside `copied`
 * (nothing copied clears nothing). Nothing outside those roots is walked: of the folders above them up to `from`, only the ones
 * left with nothing in them go. The journal ends only when the clear did. Answers how many files of the roots stayed.
 */
export const clearGallery = async (
  deps: {
    files: GalleryFiles;
    disk: FolderDisk;
    store: Pick<GalleryStore, 'namedPaths'>;
    journal: MoveJournal;
  },
  ends: Ends,
  copied: GalleryCopied,
  signal?: AbortSignal,
): Promise<number> => {
  const rebase = makeGalleryRebase(ends.from, ends.to);
  const named = new Set(deps.store.namedPaths(ends.from).map(normalizePath));
  const options: ClearOptions = {
    rewrite: (relative) => rewriteFor(relative, rebase),
    keep: (source) => {
      const key = normalizePath(source);
      return named.has(key) || !copied.files.has(key);
    },
    signal,
  };
  let stayed = 0;
  for (const root of copied.files.size === 0 ? [] : copied.roots) {
    const target = rebase(root);
    if (target !== undefined) {
      stayed += await clearCopied(deps, { from: root, to: target }, options);
      await removeEmptyParents(deps.disk, root, ends.from);
    }
  }
  await deps.journal.clear();
  return stayed;
};

/**
 * A restart's end of a gallery move the journal left, given every project (the soft tombstones of both folders too): when one's
 * output root still lies in `from` the rows never switched and nothing is deleted; else {@link clearGallery} over what
 * {@link copiedBefore} finds. The journal's entry ends either way, unless the clear fails.
 */
export const clearAfterRestart = async (
  deps: Parameters<typeof clearGallery>[0],
  ends: Ends,
  projects: readonly Project[],
): Promise<void> => {
  if (projects.some((project) => isWithinFolder(project.outputRoot.win, ends.from))) {
    // the rows never switched: the old folder is still the gallery
    await deps.journal.clear();
    return;
  }
  await clearGallery(deps, ends, await copiedBefore(deps.files, projects, ends));
};
