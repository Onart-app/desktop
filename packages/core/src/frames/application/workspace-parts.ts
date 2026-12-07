import { win32 } from 'node:path';

import { cardIdOf, isMainFrame } from '@onart/contracts';

import { joinWindows } from '../domain/frame-name.ts';
import { assertInRefs } from '../domain/trash-path.ts';
import { ownRefFiles, removeEmptyFolders } from './deletion-parts.ts';
import { allFrames } from './trash-frames.ts';
import { REFS_FOLDER } from '../../projects/index.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { AssetRepository, FrameFiles, FrameRepository, TrashDisk } from './ports.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Asset, Frame, FrameId, Project, ProjectId } from '@onart/contracts';

/**
 * The ids of every row of the project with this status, versions included (a workspace delete counts, purges or moves them in
 * chunks). A card's versions follow their main, so a list read backwards (the move's order) names a card where its main stands, not
 * wherever its versions, which hold no place, would put it.
 */
export const frameIdsOf = (
  frames: FrameRepository,
  projectId: ProjectId,
  status: Frame['status'],
): FrameId[] => {
  const rows = allFrames(frames, { projectId, status });
  const versions = Map.groupBy(
    rows.filter((row) => !isMainFrame(row)),
    cardIdOf,
  );
  const ordered = rows
    .filter(isMainFrame)
    .flatMap((main) => [main, ...(versions.get(cardIdOf(main)) ?? [])]);
  // versions whose main is of another status stay behind the rest
  const placed = new Set(ordered);
  return [...ordered, ...rows.filter((row) => !placed.has(row))].map((row) => row.id);
};

/** What a workspace delete moves: a chunk of one project's active frames into another project. */
interface MoveOutInput {
  readonly ids: FrameId[];
  readonly projectId: ProjectId;
}

/**
 * Builds the move of a workspace delete (`WorkspaceFrames.move`): runs `move` and answers the paths the files of the frames
 * that left their project lay at (the image and the sidecar of each active frame that was in another project), read from
 * the rows before the move. The folders of those paths are what the move leaves behind: `makeClearFolders` tries them
 * once the project is empty. A move that fails answers nothing, so its frames' folders stay (empty folders only).
 */
export const makeMoveOut =
  (frames: Pick<FrameRepository, 'findById'>, move: (input: MoveOutInput) => Promise<unknown>) =>
  async (input: MoveOutInput): Promise<string[]> => {
    const leaving = input.ids.flatMap((id) => {
      const frame = frames.findById(id);
      return frame?.status === 'active' && frame.projectId !== input.projectId ? [frame] : [];
    });
    await move(input);
    return leaving.flatMap((frame) => [frame.files.image.win, frame.files.sidecar.win]);
  };

/**
 * Builds the clearing of what a workspace delete's moves left in a project's root (`WorkspaceFrames.clearFolders`): the
 * folders the `left` files lay in, with their ancestors up to the root, the project’s refs folder and `_trash`, each by a
 * non-recursive «only if empty» (`removeEmptyFolders`: below the root, never a folder that is or holds another project's root,
 * one that holds anything stays). The root itself goes with the project's deletion, which asks the same of it. It runs under
 * `exclusive` (the frame actions' lock), as every writer of the project files does.
 */
export const makeClearFolders =
  (env: {
    files: Pick<FrameFiles, 'removeEmptyFolder'>;
    projects: Pick<ProjectRepository, 'list' | 'findById'>;
    exclusive: <T>(work: () => Promise<T>) => Promise<T>;
  }) =>
  (project: Project, left: readonly string[]): Promise<void> =>
    env.exclusive(async () => {
      const current = env.projects.findById(project.id);
      if (current === undefined) {
        return;
      }
      const others = env.projects
        .list()
        .filter((other) => other.id !== current.id)
        .map((other) => other.outputRoot.win);
      await removeEmptyFolders(env.files, current.outputRoot.win, left, others);
    });

/**
 * How many imported references the project's deletion removes for good: its own asset files below `<root>\.onart\refs`
 * (`workspaces.contents` counts them).
 * @throws {AppError} `INTERNAL` for an asset path outside it.
 */
export const ownRefCount = (assets: AssetRepository, project: Project): number =>
  ownRefFiles(assets, project).length;

/** Whether the project holds something of the user's: a frame, active or trashed, or a reference (`projects.delete`'s `ifEmpty`). */
export const projectHolds = (
  frames: FrameRepository,
  assets: AssetRepository,
  projectId: ProjectId,
): boolean =>
  assets.listByProject(projectId).length > 0 ||
  (['active', 'trashed'] as const).some(
    (status) => frames.list({ projectId, status, limit: 1 }).items.length > 0,
  );

/** Moves a project's imported references into another project (`makeMoveAssets`); returns how many moved. */
export type MoveAssets = (from: Project, to: Project) => Promise<number>;

/**
 * Builds the move of a project's references into another project (a workspace delete that gathers every frame into one
 * project): each asset's row goes to `to` under the same id (a request that names it still resolves) and its
 * file to `<to root>\.onart\refs\` under the same name (the content hash). An asset whose hash `to` already holds stays behind and
 * goes with its project. A file already at that name in `to`'s folder (a retry after a crash, a stray copy of a failed undo,
 * a root two projects share) is the same content: the row is reparented to it, and the source file goes once no row names
 * it, as the project's own deletion proves it (below its refs folder, unshared). A file shared with another project's asset
 * is copied, never taken from it. The row records the move (`AssetRepository.markMove`) before the file moves and `reparent` ends the record, so a crash in between leaves it for the start-up reconcile (`makeReconcileMoves`), which puts the file back; a reference whose record waits is refused (`unsettled`). The file moves first; when the row cannot follow, the file goes back. A source file that
 * is gone (a crash after the file moved, or a file the user deleted) moves the row alone, so a second call finishes what
 * the first began. Between two projects of one root the file stays and only the row moves. Two files at the source and the
 * target name that hold other bytes are never taken for one (a kept row keeps its file): the move is refused and both stay.
 * @throws {AppError} `INTERNAL` for an asset path outside the refs folder of `from`'s root (the proof a project's deletion asks of it), before
 * that file moves; `CONFLICT` (`details.reason: 'refs-differ'`) for such a pair, `unsettled` for a reference whose earlier move waits; `NOT_FOUND` when `from`'s root is not there at all (a disk unplugged), which is no missing file: the row stays.
 */
export const makeMoveAssets =
  (env: MoveAssetsEnv): MoveAssets =>
  async (from, to) => {
    let moved = 0;
    for (const asset of env.assets.listByProject(from.id)) {
      if (await moveAsset(env, { from, to, asset })) {
        moved += 1;
      }
    }
    return moved;
  };

/** What the move of references reads and writes: the rows, the files and the hash of a file. */
interface MoveAssetsEnv {
  readonly assets: AssetRepository;
  readonly files: FrameFiles;
  readonly disk: Pick<TrashDisk, 'sha256'>;
}

/** What becomes of an asset's file: it is `carry`ed to the target, the target already holds it (`adopt`), or it is not touched. */
type FateOfFile = 'carry' | 'adopt' | 'none';

/** Where an asset's file lies and goes, and what becomes of it; undefined for an asset that stays behind (`to` holds its hash). */
const placeOf = async (
  { assets, files, disk }: MoveAssetsEnv,
  { from, to, asset }: { from: Project; to: Project; asset: Asset },
): Promise<{ source: string; target: string; fate: FateOfFile } | undefined> => {
  const source = assertInRefs(from.outputRoot.win, asset.path.win);
  const target = joinWindows(joinWindows(to.outputRoot.win, REFS_FOLDER), win32.basename(source));
  if (assets.findByHash(to.id, asset.sha256) !== undefined) {
    return undefined;
  }
  const elsewhere = source.toLowerCase() !== target.toLowerCase();
  const there = elsewhere && (await files.exists(source));
  if (there && (await files.exists(target))) {
    await assertSameBytes(disk, source, target);
    return { source, target, fate: 'adopt' };
  }
  // a root out of reach is tried too: the move fails and the row keeps naming the file
  const moves = there || (elsewhere && !(await files.exists(from.outputRoot.win)));
  return { source, target, fate: moves ? 'carry' : 'none' };
};

/**
 * Proves the file at the target name holds the source's bytes before the source goes: a damaged copy may hold other bytes
 * than the file of its name in the other project's refs folder.
 * @throws {AppError} `CONFLICT` (`refs-differ`) when they differ.
 */
const assertSameBytes = async (
  disk: Pick<TrashDisk, 'sha256'>,
  source: string,
  target: string,
): Promise<void> => {
  const [mine, theirs] = await Promise.all([disk.sha256(source), disk.sha256(target)]);
  if (mine === undefined || mine !== theirs) {
    throw conflictRefusal('refs-differ', `${target} holds other bytes than ${source}; both stay`, {
      path: target,
    });
  }
};

/**
 * Takes a failed carry back: the file returns to its old place, and the record of the move is cleared once nothing of it lies
 * at the target (the row names the old place, where the file is, or where a drive that is off holds it: a retry then is not
 * refused). A copy that stays at the target (a shared file's) keeps the record, so the next start removes it as a verified copy.
 * Best effort: the caller's error is what the user hears; a file that will not go back is still in one place.
 */
const undoCarry = async (
  { assets, files }: MoveAssetsEnv,
  asset: Asset,
  { source, target }: { source: string; target: string },
): Promise<void> => {
  await files.moveIn(target, source).catch(() => undefined);
  const settled = await files.exists(target).then(
    (atTarget) => !atTarget,
    () => false,
  );
  if (settled) {
    try {
      assets.markMove(asset.id, undefined);
    } catch {
      // the row is gone or unwritable: the failure that brought us here is what the caller hears, and a record left is settled at the next start
    }
  }
};

/** Moves one asset (see `makeMoveAssets`); false when it stays behind. */
const moveAsset = async (
  env: MoveAssetsEnv,
  input: { from: Project; to: Project; asset: Asset },
): Promise<boolean> => {
  const { assets, files } = env;
  const place = await placeOf(env, input);
  if (place === undefined) {
    return false;
  }
  const { source, target, fate } = place;
  const { asset, from, to } = input;
  if (assets.pendingMove(asset.id) !== undefined) {
    throw conflictRefusal(
      'unsettled',
      `The file of reference ${asset.id} is being put back: try again when the start has settled it`,
      { ids: [asset.id] },
    );
  }
  if (fate === 'carry') {
    // the row records the move before the file moves, and `reparent` ends the record: a crash in between leaves it, and the
    // next start puts the file back (`makeReconcileMoves`)
    assets.markMove(asset.id, { from: source, to: target });
  }
  try {
    if (fate === 'carry') {
      const shared = assets.findByPath(source).some((other) => other.projectId !== from.id);
      await (shared ? files.copyIn(source, target) : files.moveIn(source, target));
    }
    // an adopted file's source is still to go: the row records it with its new place, so a crash before it goes leaves the
    // record, and the next start removes the source once it proves the same bytes (`makeReconcileMoves`)
    assets.reparent(
      asset.id,
      to.id,
      target,
      fate === 'adopt' ? { from: source, to: target } : undefined,
    );
  } catch (error) {
    if (fate === 'carry') {
      await undoCarry(env, asset, { source, target });
    }
    throw error;
  }
  if (fate === 'adopt') {
    if (assets.findByPath(source).length === 0) {
      await files.remove(source);
    }
    assets.markMove(asset.id, undefined);
  }
  return true;
};

/**
 * Builds the check that a project's files are out of reach: its root folder is not there (a disk unplugged) while its rows
 * name files under it, active frames or references. Moving such a project's frames would fail on the first, and a
 * project made for them would stay empty.
 */
export const makeFilesOutOfReach =
  ({
    frames,
    assets,
    files,
  }: {
    frames: FrameRepository;
    assets: AssetRepository;
    files: FrameFiles;
  }): ((project: Project) => Promise<boolean>) =>
  async (project) =>
    (frameIdsOf(frames, project.id, 'active').length > 0 || ownRefCount(assets, project) > 0) &&
    !(await files.exists(project.outputRoot.win));
