import { AppError, sameFolder } from '@onart/contracts';

import {
  changedBetween,
  clearCopied,
  copyItemOf,
  isWithinFolder,
  joinPath,
} from '../../projects/index.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { CopyItem, GalleryEntry, GalleryFiles } from '../../projects/index.ts';
import type { EngineMove, Ends, FolderDisk } from './ports.ts';
import type { FolderMoveStatus, GalleryMoveStatus } from '@onart/contracts';

/** The gallery's status as the folders' API says it. */
export const ofGallery = (status: GalleryMoveStatus): FolderMoveStatus => {
  switch (status.state) {
    case 'idle':
      return status;
    case 'moving':
      return { ...status, kind: 'gallery', cancellable: false };
    case 'done':
      return { ...status, kind: 'gallery' };
    case 'failed':
      return { ...status, kind: 'gallery', stayed: 0 };
  }
};

/** One folder of files a move copies: its two ends, its items and the scan they were made from. */
export interface Part {
  readonly ends: Ends;
  readonly items: readonly CopyItem[];
  readonly scan: readonly GalleryEntry[];
}

/**
 * The folders of files a move copies: the folder itself, or, for the engine, the one that moves beside it (none when it does not
 * change place).
 */
export const endsOf = (engine: EngineMove | undefined, ends: Ends): Ends[] => {
  if (engine === undefined) {
    return [ends];
  }
  const beside = engine.alongside?.(ends);
  return beside === undefined ? [] : [beside];
};

/**
 * Refuses the switch when a folder copied changed under the copy.
 * @throws {AppError} `CONFLICT` (`changed`)
 */
export const ensureUnchanged = async (
  files: GalleryFiles,
  parts: readonly Part[],
  signal: AbortSignal,
): Promise<void> => {
  for (const part of parts) {
    const changed = changedBetween(part.scan, await files.scan(part.ends.from, signal));
    if (changed !== undefined) {
      throw conflictRefusal(
        'changed',
        `The folder changed while it was copied (${joinPath(part.ends.from, changed)}); nothing was moved: try again`,
      );
    }
  }
};

/**
 * The folder a move of `kind` leaves: always the one in force, which a `from` may only name again (a retry, a move back); any other
 * folder of the PC is never copied and cleared through this door.
 * @throws {AppError} `INVALID_INPUT` (`none`: no folder in force; `not-in-force`: a `from` that is another folder)
 */
export const leftFolder = (
  kind: string,
  inForce: string | undefined,
  from: string | undefined,
): string => {
  if (inForce === undefined) {
    throw new AppError('INVALID_INPUT', `There is no ${kind} folder in force to move`, {
      details: { key: 'from', reason: 'none' },
    });
  }
  if (from !== undefined && !sameFolder(from, inForce)) {
    throw new AppError('INVALID_INPUT', `${from} is not the ${kind} folder in force (${inForce})`, {
      details: { key: 'from', reason: 'not-in-force' },
    });
  }
  return inForce;
};

/**
 * Refuses a new folder that lies in the folder it leaves or holds it: the copy would land in what it copies, and the clear would
 * delete by paths that meet.
 * @throws {AppError} `INVALID_INPUT` (`inside` or `holds`, `what` the kind)
 */
export const refuseNested = (kind: string, from: string, to: string): void => {
  const inside = isWithinFolder(to, from);
  if (inside || isWithinFolder(from, to)) {
    throw new AppError(
      'INVALID_INPUT',
      inside
        ? `The new folder ${to} lies in the ${kind} folder ${from}; choose a folder beside it`
        : `The new folder ${to} holds the ${kind} folder ${from}; choose a folder beside it`,
      { details: { key: 'to', reason: inside ? 'inside' : 'holds', what: kind } },
    );
  }
};

/** The files of `from` as items to copy to `to`, each marked absent or already there; refuses a different file. */
export const itemsOf = async (
  files: GalleryFiles,
  { from, to }: Ends,
  signal: AbortSignal,
): Promise<{ items: CopyItem[]; scan: GalleryEntry[] }> => {
  const scan = await files.scan(from, signal);
  const items: CopyItem[] = [];
  for (const entry of scan) {
    signal.throwIfAborted();
    const source = joinPath(from, entry.path);
    items.push(await copyItemOf(files, entry, { source, target: joinPath(to, entry.path) }));
  }
  return { items, scan };
};

/**
 * Clears what a move left behind: each folder of files it copied (`clearCopied`, which the gallery's move shares) first, then the engine's old folder by its own
 * list. The engine's record is the last to go, so a stop in between leaves a list for the next try. Answers how many entries stayed.
 */
export const clearMoved = async (
  deps: { files: GalleryFiles; disk: FolderDisk },
  engine: EngineMove | undefined,
  ends: Ends,
): Promise<number> => {
  let stayed = 0;
  for (const part of endsOf(engine, ends)) {
    stayed += await clearCopied(deps, part);
  }
  return stayed + (await clearEngine(engine, ends.from));
};

/** The engine's old home cleared by its list; with no engine installed there is no list, so there is nothing to clear and nothing stayed. */
const clearEngine = async (engine: EngineMove | undefined, from: string): Promise<number> => {
  try {
    return (await engine?.clear(from)) ?? 0;
  } catch (error) {
    if (error instanceof AppError && error.code === 'ENGINE_UNAVAILABLE') {
      return 0;
    }
    throw error;
  }
};
