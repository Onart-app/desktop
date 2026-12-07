import { win32 } from 'node:path';

import {
  baseNameOf,
  freePair,
  movePair,
  namedInTrash,
  placedAt,
  relocateThenAnnounce,
  sidecarText,
} from './move-pair.ts';
import { needSource, proveTrashed, trashRootFor } from './trash-frames.ts';

import type { MoveWarn } from './move-pair.ts';
import type { FrameFiles, FrameRepository } from './ports.ts';
import type { TrashPlaces } from '../domain/trash-path.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { Frame, Project, Thread, TurnId } from '@onart/contracts';

/** What moving a card's trashed and deleted rows needs: the rows, the disk, the projects (tombstones too) and where the trash lies. */
export interface FollowBase {
  readonly frames: Pick<
    FrameRepository,
    'relocate' | 'baseNameTaken' | 'trashedNames' | 'markMove' | 'pendingMove'
  >;
  readonly files: FrameFiles;
  readonly projects: Pick<ProjectRepository, 'findById' | 'findTombstone'>;
  readonly workspaces: Pick<WorkspaceRepository, 'findById'>;
  readonly trash: TrashPlaces;
}

/** Where a followed row lands: the target project, its thread and turn there, and the call that announces a new twin turn. */
export interface FollowPlace {
  readonly target: Project;
  readonly thread: Thread;
  readonly turnId: TurnId;
  readonly announce: () => void;
}

/** The row as it will be in the target: project, thread and turn changed, and a trashed one's place of origin flat in the new root. */
const placedIn = (frame: Frame, place: FollowPlace): Frame => ({
  ...frame,
  projectId: place.target.id,
  threadId: place.thread.id,
  turnId: place.turnId,
  ...(frame.trashedFrom === undefined
    ? {}
    : { trashedFrom: { ...frame.trashedFrom, path: win32.basename(frame.trashedFrom.path) } }),
});

/**
 * A deleted row follows its card: no file lies anywhere, so only its row changes; a file name the target already uses is replaced
 * in the row's paths by a free one, so the row keeps the name it is indexed under.
 */
const followPurged = async (base: FollowBase, frame: Frame, place: FollowPlace): Promise<Frame> => {
  const to = await freePair(base.files, win32.dirname(frame.files.image.win), frame, {
    taken: (name) => base.frames.baseNameTaken(place.target.id, name),
  });
  const placed = placedAt(placedIn(frame, place), to);
  relocateThenAnnounce(base.frames, { from: frame, to: placed, announce: place.announce });
  return placed;
};

/** The files of a trashed row that lie there, each proven to be in its project's trash before anything moves or is rewritten. */
const proveFiles = async (base: FollowBase, frame: Frame, project: Project): Promise<void> => {
  const prove = proveTrashed(base, project);
  for (const path of [frame.files.image.win, frame.files.sidecar.win]) {
    if (await base.files.exists(path)) {
      prove(path);
    }
  }
};

/**
 * A trashed row follows its card by its row alone while its file name is free in the target; its sidecar, which names the project,
 * thread and turn, is rewritten in the trash first and put back when the row cannot follow. A name the target already uses
 * renames both files inside the trash under a free name (`movePair`, which undoes itself on a failure).
 */
const followTrashed = async (
  base: FollowBase,
  frame: Frame,
  place: FollowPlace,
  warn: MoveWarn | undefined,
): Promise<Frame> => {
  const { project } = needSource(base.projects, frame);
  const next = placedIn(frame, place);
  const commit = (row: Frame): void => {
    relocateThenAnnounce(base.frames, { from: frame, to: row, announce: place.announce });
  };
  await proveFiles(base, frame, project);
  if (!base.frames.baseNameTaken(place.target.id, baseNameOf(frame.files.image.win))) {
    const sidecar = frame.files.sidecar.win;
    const before = await base.files.readText(sidecar);
    if (before !== undefined) {
      await base.files.writeText(sidecar, sidecarText(next));
    }
    try {
      commit(next);
    } catch (error) {
      if (before !== undefined) {
        // best effort: the failure of the row is what the caller hears; a sidecar that cannot be put back names the target
        await base.files.writeText(sidecar, before).catch(() => undefined);
      }
      throw error;
    }
    return next;
  }
  const folder = trashRootFor(base, project);
  const names = base.frames.trashedNames();
  const to = await freePair(base.files, folder, frame, {
    taken: (name) =>
      base.frames.baseNameTaken(place.target.id, name) || namedInTrash(names, folder, frame)(name),
  });
  const imageGone = !(await base.files.exists(frame.files.image.win));
  return movePair(base, { frame, to, next, warn, imageGone }, commit);
};

/**
 * Moves a trashed or deleted row of a moved card into the target project: by its row, never by `apply` (which refuses a
 * deleted row), under a file name the target does not use. Returns the row as it is now.
 * @throws {AppError} `INTERNAL` for a file of a trashed row that does not lie in its trash; `CONFLICT` as `relocate` says.
 */
export const followStub = (
  base: FollowBase,
  frame: Frame,
  place: FollowPlace,
  warn?: MoveWarn,
): Promise<Frame> =>
  frame.status === 'trashed'
    ? followTrashed(base, frame, place, warn)
    : followPurged(base, frame, place);
