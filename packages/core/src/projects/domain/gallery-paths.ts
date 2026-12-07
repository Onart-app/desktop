import {
  AppError,
  isRecord,
  normalizePath,
  pathPairFromWindows,
  sameFolder,
} from '@onart/contracts';

import { TRASH_FOLDER } from './project.ts';

import type { PathRefusalKind, Project } from '@onart/contracts';

/** Whether `path` is `folder` or lies in it (Windows: case-insensitive). */
export const isWithinFolder = (path: string, folder: string): boolean => {
  const [inner, outer] = [normalizePath(path), normalizePath(folder)];
  return inner === outer || inner.startsWith(`${outer}\\`);
};

/** A file under a folder, with the backslash the folders of the studio use. */
export const joinPath = (root: string, relative: string): string =>
  `${root.replace(/[\\/]+$/, '')}\\${relative}`;

/** Whether one of two folders equals or lies in the other. */
export const foldersMeet = (a: string, b: string): boolean =>
  isWithinFolder(a, b) || isWithinFolder(b, a);

/** Maps a Windows path from the old gallery to the same place in the new one. */
export type GalleryRebase = (path: string) => string | undefined;

/**
 * The path mapping of a gallery move: a path in `from` (or `from` itself) becomes the same
 * relative path under `to`, written as `to` was; a path elsewhere maps to `undefined`.
 */
export const makeGalleryRebase =
  (from: string, to: string): GalleryRebase =>
  (path) => {
    if (!isWithinFolder(path, from)) {
      return undefined;
    }
    const rest = path.replaceAll('/', '\\').slice(from.replace(/[\\/]+$/, '').length);
    return `${to.replace(/[\\/]+$/, '')}${rest}`;
  };

/** What a gallery move is about: the projects that move and the folders to copy. */
export interface GalleryPlan {
  /** Projects whose output root is `from` or inside it. */
  readonly moved: readonly Project[];
  /**
   * Their output roots without the ones nested inside another, in comparable order, and the gallery's shared trash
   * `<from>\_trash` (its rows are rebased with the rest; a missing folder scans as empty).
   */
  readonly roots: readonly string[];
  /** The gallery's shared trash `<from>\_trash`: the frames of any project lying there move with it. */
  readonly trash: string;
}

const refuse = (key: 'from' | 'to', message: string, kind?: PathRefusalKind): never => {
  throw new AppError('INVALID_INPUT', message, { details: { key, ...kind } });
};

/**
 * Chooses what moves: every project whose output root lies in `from`. The two
 * folders must differ and neither may lie in the other (the copy would feed itself).
 * @throws {AppError} `INVALID_INPUT` (`details.key` `from` or `to`) for a refused pair, or when
 * no project keeps its frames in `from`.
 */
export const planGalleryMove = (
  projects: readonly Project[],
  from: string,
  to: string,
): GalleryPlan => {
  if (isWithinFolder(to, from)) {
    refuse(
      'to',
      sameFolder(to, from)
        ? `The gallery is in ${from} already`
        : `The new folder ${to} lies in the gallery ${from}; choose a folder beside it`,
      { reason: 'inside', what: 'gallery' },
    );
  }
  if (isWithinFolder(from, to)) {
    refuse('to', `The new folder ${to} holds the gallery ${from}; choose a folder beside it`, {
      reason: 'holds',
      what: 'gallery',
    });
  }
  const moved = projects.filter((project) => isWithinFolder(project.outputRoot.win, from));
  if (moved.length === 0) {
    refuse('from', `No project keeps its frames in ${from}`);
  }
  const unique = [
    ...new Map(
      moved.map((one) => [normalizePath(one.outputRoot.win), one.outputRoot.win]),
    ).values(),
  ];
  // a root inside another one is copied with it
  const trash = `${from.replace(/[\\/]+$/, '')}\\${TRASH_FOLDER}`;
  const all = [...unique, trash];
  const roots = all.filter(
    (root) => !all.some((other) => other !== root && isWithinFolder(root, other)),
  );
  return { moved, roots, trash };
};

/** A `{ win, wsl }` pair moved through `rebase`; undefined when it does not lie in the old gallery. */
const rebasePair = (pair: unknown, rebase: GalleryRebase): Record<string, unknown> | undefined => {
  const win = isRecord(pair) && typeof pair.win === 'string' ? rebase(pair.win) : undefined;
  return win === undefined ? undefined : { ...pathPairFromWindows(win) };
};

/**
 * A row's unfinished file move (`moving`: plain Windows paths, and `from` of a `movePair` move) moved through `rebase`;
 * undefined when it is absent or names nothing in the old gallery.
 */
const rebaseMoving = (
  moving: unknown,
  rebase: GalleryRebase,
): Record<string, unknown> | undefined => {
  if (!isRecord(moving)) {
    return undefined;
  }
  const next: Record<string, unknown> = { ...moving };
  let changed = false;
  for (const key of ['image', 'sidecar']) {
    const path = next[key];
    const moved = typeof path === 'string' ? rebase(path) : undefined;
    if (moved !== undefined) {
      next[key] = moved;
      changed = true;
    }
  }
  // the places a `movePair` move comes from are paths of the old gallery too
  const from = rebaseMoving(moving.from, rebase);
  if (from !== undefined) {
    next.from = from;
    changed = true;
  }
  return changed ? next : undefined;
};

/**
 * A frame document (a sidecar, or a frame row's JSON) with `files.image` and `files.sidecar`, and a row's recorded move
 * (`moving.image`, `moving.sidecar` and `moving.from`), moved through `rebase`; undefined when nothing in it needs
 * to change. Other keys are kept.
 */
export const rebaseFrameDocument = (
  document: unknown,
  rebase: GalleryRebase,
): Record<string, unknown> | undefined => {
  if (!isRecord(document) || !isRecord(document.files)) {
    return undefined;
  }
  const files: Record<string, unknown> = { ...document.files };
  let changed = false;
  for (const key of ['image', 'sidecar']) {
    const moved = rebasePair(files[key], rebase);
    if (moved !== undefined) {
      files[key] = moved;
      changed = true;
    }
  }
  const moving = rebaseMoving(document.moving, rebase);
  if (moving === undefined && !changed) {
    return undefined;
  }
  return { ...document, files, ...(moving === undefined ? {} : { moving }) };
};

/**
 * A sidecar's text after the move: its `files` point to the new place, so the sidecars alone
 * still rebuild the index. Text that is not a sidecar stays as it is.
 */
export const rebaseSidecarText = (text: string, rebase: GalleryRebase): string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  const moved = rebaseFrameDocument(parsed, rebase);
  return moved === undefined ? text : `${JSON.stringify(moved, null, 2)}\n`;
};

/** The text rewrite a gallery move gives the file at `path` (a sidecar's `files` follow the move); every other file is copied as it is. */
export const rewriteFor = (
  path: string,
  rebase: GalleryRebase,
): ((text: string) => string) | undefined =>
  path.toLowerCase().endsWith('.json') ? (text) => rebaseSidecarText(text, rebase) : undefined;

/**
 * `value` (parsed JSON) with every string that `rebase` maps replaced by its new place, anywhere in
 * the document; `undefined` when nothing changed. Used for a job's `resolved` and `postprocess`,
 * whose input paths sit at depths no schema of ours pins down here.
 */
export const rebaseJsonPaths = (value: unknown, rebase: GalleryRebase): unknown => {
  const moves = { count: 0 };
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const moved = rebase(node);
      moves.count += moved === undefined ? 0 : 1;
      return moved ?? node;
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (isRecord(node)) {
      return Object.fromEntries(Object.entries(node).map(([key, one]) => [key, walk(one)]));
    }
    return node;
  };
  const next = walk(value);
  return moves.count > 0 ? next : undefined;
};

/** A row's recorded file move (`moving`): where its files go to and, for a `movePair` move, where they come from (Windows paths). */
export interface MovingPaths {
  readonly image: string;
  readonly sidecar: string;
  /** Where the files of a `movePair` move come from. */
  readonly from?: { readonly image: string; readonly sidecar: string } | undefined;
}

/** Where a frame's two files lie, as its row says (Windows paths), and its recorded file move. */
export interface FramePaths {
  readonly image: string;
  readonly sidecar: string;
  /** The row's recorded move (`moving`), when it has one. */
  readonly moving?: MovingPaths;
}

/**
 * A sidecar's text with its `files.image` and `files.sidecar`, and its `moving` when the row has one, set to where its row
 * says they are (`projects.relocate` finishing a sidecar a first run could not write); text that is not a sidecar, or
 * already says so, stays as it is.
 */
export const sidecarTextWithFiles = (text: string, files: FramePaths): string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!isRecord(parsed) || !isRecord(parsed.files)) {
    return text;
  }
  const next = {
    ...parsed,
    files: {
      ...parsed.files,
      image: { ...pathPairFromWindows(files.image) },
      sidecar: { ...pathPairFromWindows(files.sidecar) },
    },
    ...(files.moving === undefined
      ? {}
      : { moving: { ...(isRecord(parsed.moving) ? parsed.moving : {}), ...files.moving } }),
  };
  return JSON.stringify(next) === JSON.stringify(parsed)
    ? text
    : `${JSON.stringify(next, null, 2)}\n`;
};
