import { clearProjectFolders, ownRefFiles } from './deletion-parts.ts';
import { allFrames, placesBefore } from './trash-frames.ts';

import type { AssetRepository, FrameFiles, FrameRepository } from './ports.ts';
import type { MoveWarn } from './move-pair.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Clock } from '../../system/index.ts';
import type { Project, ProjectId } from '@onart/contracts';

/** What a tombstone's end stands on: the rows it reads and removes, and the files a soft tombstone still owes. */
export interface EndTombstoneDeps {
  readonly frames: FrameRepository;
  readonly projects: ProjectRepository;
  readonly assets: AssetRepository;
  readonly files: Pick<FrameFiles, 'remove' | 'removeEmptyFolder'>;
  /** Hears a clean-up that failed: the rows are gone, the files it left no row names. */
  readonly warn?: MoveWarn | undefined;
}

/**
 * How long a soft tombstone that holds assets (references the user can still get back by the undo) and no trashed frame is kept
 * before the start ends it (whatever the studio keeps has an owner that ends it).
 */
export const SOFT_TOMBSTONE_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** True when the project still holds a trashed frame. */
const holdsTrashed = (frames: FrameRepository, projectId: ProjectId): boolean =>
  frames.list({ projectId, status: 'trashed', limit: 1 }).items.length > 0;

/**
 * The asset files and the folder candidates a soft tombstone owes: the burial left them for the undo. Its asset
 * files below `<root>\.onart\refs` (one that another project's asset also names stays), and the places its purged frames lay in.
 * Read before the rows go; a project whose asset names a path outside both owes nothing (logged), its rows end all the same.
 */
const owedBy = (
  deps: EndTombstoneDeps,
  project: Project,
): { refs: string[]; candidates: string[] } => {
  try {
    const refs = ownRefFiles(deps.assets, project);
    const purged = allFrames(deps.frames, { projectId: project.id, status: 'purged' });
    const lay = purged.flatMap((frame) => [frame.files.sidecar.win, frame.files.image.win]);
    return {
      refs,
      candidates: [...refs, ...lay, ...placesBefore(project.outputRoot.win, purged)],
    };
  } catch (error) {
    deps.warn?.('the files of a project in the trash could not be listed: they stay', {
      project: project.id,
      message: error instanceof Error ? error.message : String(error),
    });
    return { refs: [], candidates: [] };
  }
};

/**
 * Ends one tombstone for good: its rows go. A soft one (a project the user sent to the trash) kept its asset
 * files for the undo, so they go now, then the folders left empty, by the code a project's deletion uses. A failure there is
 * logged and leaves files no row names, never a tombstone that cannot end.
 */
export const endTombstone = async (deps: EndTombstoneDeps, id: ProjectId): Promise<void> => {
  const soft = deps.projects.findSoftTombstone(id);
  const owed = soft === undefined ? undefined : owedBy(deps, soft);
  deps.projects.remove(id);
  if (soft === undefined || owed === undefined) {
    return;
  }
  try {
    for (const path of owed.refs) {
      await deps.files.remove(path);
    }
    await clearProjectFolders(deps, soft, owed.candidates);
  } catch (error) {
    deps.warn?.('the files of a project ended in the trash could not all be removed: they stay', {
      project: id,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};

/** What the start's end of the empty tombstones stands on: the tombstone's own deps and the time of the start. */
export interface EndEmptyTombstonesDeps extends EndTombstoneDeps {
  readonly clock: Clock;
}

/**
 * Whether the start ends a tombstone: it holds no trashed frame, and — when it is a soft one (a project the user sent to the trash) that still holds assets, whose references an undo brings back — it is older than `SOFT_TOMBSTONE_KEEP_MS`. A soft one
 * with no asset, and every old full burial, end at once.
 */
const endsAtStart = (
  deps: EndEmptyTombstonesDeps,
  { project, trashed, deletedAt }: ReturnType<ProjectRepository['listTombstones']>[number],
): boolean => {
  if (trashed > 0) {
    return false;
  }
  if (
    deps.projects.findSoftTombstone(project.id) === undefined ||
    deps.assets.listByProject(project.id).length === 0
  ) {
    return true;
  }
  return deps.clock.now().getTime() - Date.parse(deletedAt) > SOFT_TOMBSTONE_KEEP_MS;
};

/**
 * Builds the start's end of the tombstones left without a trashed frame (a crash between their last frame and their end, or a
 * project sent to the trash with no frame), the files a soft one owes with them; a soft one that holds assets waits out
 * `SOFT_TOMBSTONE_KEEP_MS`. Answers how many ended.
 */
export const makeEndEmptyTombstones =
  (deps: EndEmptyTombstonesDeps): (() => Promise<number>) =>
  async () => {
    const empty = deps.projects.listTombstones().filter((one) => endsAtStart(deps, one));
    for (const { project } of empty) {
      await endTombstone(deps, project.id);
    }
    return empty.length;
  };

/**
 * Ends each tombstone among `projectIds` that holds no trashed frame any more: its rows go (`endTombstone`). Runs under
 * the frame lock, where the frames that leave the trash leave it.
 */
export const endTombstones = async (
  deps: EndTombstoneDeps,
  projectIds: Iterable<ProjectId>,
): Promise<void> => {
  for (const id of new Set(projectIds)) {
    if (deps.projects.findTombstone(id) !== undefined && !holdsTrashed(deps.frames, id)) {
      await endTombstone(deps, id);
    }
  }
};
