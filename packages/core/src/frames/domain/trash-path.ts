import { AppError } from '@onart/contracts';

import { joinWindows } from './frame-name.ts';
import { REFS_FOLDER, TRASH_FOLDER } from '../../projects/index.ts';

import type { SessionFolders } from '../../projects/index.ts';
import type { Workspace } from '@onart/contracts';

/** Where the trash folders lie: the gallery folder in force (`paths.gallery`, else `<dataDir>\projects`) and the sessions'. */
export interface TrashPlaces {
  /** Read at each call: a gallery move or a settings change may have changed it. */
  readonly gallery: () => string;
  /** The owner of the anonymous sessions' folders (`S\_trash`). */
  readonly sessions: Pick<SessionFolders, 'trashRoot'>;
}

/**
 * The trash folder of a project's frames, by its workspace's kind: `<gallery>\_trash` for a normal
 * workspace, the session's `trashRoot` (`<dataDir>\anonymous\<workspaceId>\_trash`, beside its `frames`) for the anonymous one.
 */
export const trashRootOf = (
  workspace: Pick<Workspace, 'id' | 'kind'>,
  places: TrashPlaces,
): string =>
  workspace.kind === 'anonymous'
    ? places.sessions.trashRoot(workspace.id)
    : joinWindows(places.gallery(), TRASH_FOLDER);

/**
 * The part of `path` below `base` with backslashes, or `undefined` when `path` is not inside it (Windows: any letter
 * case): what `trashedFrom.path` records of a frame's image below its project's root.
 */
export const pathBelow = (base: string, path: string): string | undefined => {
  const prefix = `${base.replaceAll('/', '\\').replace(/\\+$/, '')}\\`;
  const normal = path.replaceAll('/', '\\');
  return normal.toLowerCase().startsWith(prefix.toLowerCase())
    ? normal.slice(prefix.length)
    : undefined;
};

const outside = (path: string, base: string): AppError =>
  new AppError('INTERNAL', `The file ${path} is not under ${base}`, { details: { path, base } });

/** Whether `path` names something below `base`: below it, no empty, `.` or `..` segment, not `base` itself. */
export const isProvenBelow = (base: string, path: string): boolean => {
  const relative = pathBelow(base, path);
  return (
    relative !== undefined &&
    !relative.split('\\').some((part) => part === '' || part === '.' || part === '..')
  );
};

/**
 * Proves `path` names something below `base` ({@link isProvenBelow}) and returns it: the test every deletion for good
 * passes before a file is removed.
 * @throws {AppError} `INTERNAL` when it does not.
 */
export const assertBelow = (base: string, path: string): string => {
  if (!isProvenBelow(base, path)) {
    throw outside(path, base);
  }
  return path;
};

/**
 * Proves `path` names a file standing directly in a folder named `_trash` (any case) and returns it: the shared trash is flat, so a frame trashed into the gallery's `_trash` stays provable after the gallery folder changed. A `_trash` higher up
 * is no proof, nor is an empty, `.` or `..` segment, nor a path that does not start at a drive (a relative one reads from
 * wherever the server runs).
 * @throws {AppError} `INTERNAL` when it does not.
 */
export const assertDirectlyInTrash = (path: string): string => {
  const parts = path.replaceAll('/', '\\').split('\\');
  const parent = parts.at(-2);
  if (
    !/^[a-z]:$/i.test(parts[0] ?? '') ||
    parent?.toLowerCase() !== TRASH_FOLDER ||
    parts.some((part) => part === '' || part === '.' || part === '..')
  ) {
    throw outside(path, TRASH_FOLDER);
  }
  return path;
};

/**
 * Proves `path` names a file inside a project's refs folder `<root>\.onart\refs` and returns it: the test a deletion or a move
 * of a project's references passes.
 * @throws {AppError} `INTERNAL` when it does not.
 */
export const assertInRefs = (root: string, path: string): string =>
  assertBelow(joinWindows(root, REFS_FOLDER), path);
