import { win32 } from 'node:path';

import { AppError, MAX_FRAMES_PER_CALL } from '@onart/contracts';

import { joinWindows } from '../domain/frame-name.ts';
import {
  assertBelow,
  assertDirectlyInTrash,
  isProvenBelow,
  pathBelow,
  trashRootOf,
} from '../domain/trash-path.ts';
import {
  baseNameOf,
  freePair,
  isCrashLeftover,
  movePair,
  namedInTrash,
  reserveNames,
  sidecarBeside,
  withoutTrashedFrom,
} from './move-pair.ts';
import { handingOver } from './set-main.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { CardPlan } from './card-acts.ts';
import type { Change } from './frame-change.ts';
import type { MoveWarn } from './move-pair.ts';
import type { SetMainDeps } from './set-main.ts';
import type { CardPlace, FrameFiles, FrameRepository, TrashMoveTarget } from './ports.ts';
import type { TrashPlaces } from '../domain/trash-path.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { Frame, FramesRestoreRefused, Project, ProjectId } from '@onart/contracts';

/** What the trash stands on: the frames, their files, the projects (tombstones too) and where the trash lies. */
export interface TrashDeps {
  readonly frames: FrameRepository;
  readonly files: FrameFiles;
  readonly projects: ProjectRepository;
  /** A frame's trash root depends on its workspace's kind. */
  readonly workspaces: Pick<WorkspaceRepository, 'findById'>;
  readonly trash: TrashPlaces;
  /** Hears what a move leaves for the user (a file left in its old place, a frame that could not move); logged. */
  readonly warn?: MoveWarn | undefined;
}

/** Where a trashed frame came from: its live project, or the tombstone of a deleted one (`deleted`). */
export interface TrashSource {
  readonly project: Project;
  readonly deleted: boolean;
}

/** The frame's project, live or a tombstone; `undefined` when neither (unknown, or closed while it is being deleted). */
export const sourceOf = (
  projects: Pick<ProjectRepository, 'findById' | 'findTombstone'>,
  frame: Frame,
): TrashSource | undefined => {
  const live = projects.findById(frame.projectId);
  if (live !== undefined) {
    return { project: live, deleted: false };
  }
  const tombstone = projects.findTombstone(frame.projectId);
  return tombstone === undefined ? undefined : { project: tombstone, deleted: true };
};

/** {@link sourceOf}, or `NOT_FOUND` as an action on a frame of a gone project answers. */
export const needSource = (
  projects: Pick<ProjectRepository, 'findById' | 'findTombstone'>,
  frame: Frame,
): TrashSource => {
  const source = sourceOf(projects, frame);
  if (source === undefined) {
    throw new AppError('NOT_FOUND', `The project ${frame.projectId} of frame ${frame.id} is gone`, {
      details: { id: frame.projectId },
    });
  }
  return source;
};

/** The trash root of `project`'s frames (`trashRootOf` by its workspace's kind; a workspace not found counts as normal). */
export const trashRootFor = (
  { workspaces, trash }: Pick<TrashDeps, 'workspaces' | 'trash'>,
  project: Project,
): string =>
  trashRootOf(
    { id: project.workspaceId, kind: workspaces.findById(project.workspaceId)?.kind ?? 'normal' },
    trash,
  );

/**
 * The proof a trashed frame's file passes before a purge deletes it: below its trash root, else standing directly in a folder
 * named `_trash` (the shared trash is flat: the file of a frame trashed before the gallery folder changed lies in the old one).
 * @throws {AppError} `INTERNAL` for a path in neither.
 */
export const proveTrashed =
  (deps: Pick<TrashDeps, 'workspaces' | 'trash'>, project: Project) =>
  (path: string): string =>
    isProvenBelow(trashRootFor(deps, project), path) ? path : assertDirectlyInTrash(path);

/** The image and sidecar paths a root-relative image path names (the sidecar is the image's name with `.json`). */
const pairAt = (root: string, imagePath: string): TrashMoveTarget => {
  const image = joinWindows(root, imagePath);
  return { image, sidecar: sidecarBeside(image) };
};

/**
 * Builds the trash of one active frame (`frames.trash`): the PNG and its sidecar go flat into the trash root under one
 * free base name, the row and the sidecar get `trashedFrom` (the image's path below the root) and the new `files`. Build
 * one per call: the names the trashed rows hold are read once, on its first frame. A frame whose image is gone is trashed
 * in its row alone: its sidecar, when there, moves as always, and the row names the trash place its image
 * would lie in, where nothing is, as a row whose file the user deleted from the trash reads and purges.
 * Its `trashedFrom` is the path below the root, or the file name alone for a row left outside the root (no path is moved
 * whose file is not found). With `card` the row goes with its whole card: `trashedFrom.card` says so, and a
 * restore of the card's main finds it by that. Every row of the act gets `trashedAt: at`, the one time the act began.
 * `closed` is the project of a deletion that has closed it: its frames are found no other way, so it is taken as given.
 * @throws {AppError} `NOT_FOUND` when its project is gone, `INTERNAL` when its image or sidecar is there but not below the
 * project's root.
 */
const makeTrashOne = (
  deps: TrashDeps,
  at: number,
  closed?: Project,
): ((frame: Frame, card?: boolean) => Promise<Change>) => {
  let names: Set<string> | undefined;
  return async (frame, card = false) => {
    if (frame.status === 'trashed') {
      return undefined;
    }
    const project =
      closed?.id === frame.projectId ? closed : needSource(deps.projects, frame).project;
    const root = project.outputRoot.win;
    const image = frame.files.image.win;
    const imageGone = !(await deps.files.exists(image));
    // every file the move takes is proven below the root first: a sidecar left beside a gone image outside it stays
    if (await deps.files.exists(frame.files.sidecar.win)) {
      assertBelow(root, frame.files.sidecar.win);
    }
    const path = imageGone
      ? (pathBelow(root, image) ?? win32.basename(image))
      : (pathBelow(root, assertBelow(root, image)) ?? '');
    const trash = trashRootFor(deps, project);
    names ??= deps.frames.trashedNames();
    // a trash that crashed after the files moved and before the row followed finds its pair in the trash: it is the frame's own
    let adopted = false;
    const to = await freePair(deps.files, trash, frame, {
      taken: namedInTrash(names, trash, frame),
      ...(imageGone
        ? {
            adopt: async (candidate: string) => {
              adopted = await isCrashLeftover(deps, frame, project, candidate);
              return adopted;
            },
          }
        : {}),
    });
    const next: Frame = {
      ...frame,
      status: 'trashed',
      trashedAt: at,
      trashedFrom: { path, ...(card ? { card: true as const } : {}) },
    };
    const placed = await movePair(
      deps,
      { frame, to, next, warn: deps.warn, imageGone, adopted },
      (row) => {
        deps.frames.update(row);
      },
    );
    reserveNames(names, to);
    return { next: placed, rowWritten: true, action: 'trash' };
  };
};

/**
 * Builds the trash of the rows of a card plan (`planCardAct`): each goes as `makeTrashOne` trashes it, the rows of a whole card
 * marked as such. A main that goes alone hands its card to its heir first (`handingOver`), so the card never lacks a main. `at`
 * (epoch ms) is when the act began: the one time every row of it enters the trash with, so the trash lists them together.
 * `closed`: see `makeTrashOne`.
 */
export const makeTrashPlanned = (
  deps: TrashDeps & SetMainDeps,
  plan: CardPlan,
  at: number,
  closed?: Project,
): ((frame: Frame) => Promise<Change>) => {
  const trashOne = makeTrashOne(deps, at, closed);
  return (frame) => {
    const heir = plan.heirs.get(frame.id);
    // the row is read again once the card is handed over: the marks left it, and its snapshot still holds them
    return handingOver(deps, { id: frame.id, heir }, () =>
      trashOne(
        heir === undefined ? frame : (deps.frames.findById(frame.id) ?? frame),
        plan.withCard.has(frame.id),
      ),
    );
  };
};

/**
 * Builds the restore of one trashed frame into its own live project: back to `trashedFrom.path` (a frame trashed before
 * the shared trash: its place without `_trash`) when both files are free there, else flat in the root under a free name. The row
 * is re-indexed under the name it got and loses `trashedFrom`. `card` (a version that leaves its card for one of its own) is
 * written by the same statement as the row, once the files have moved: a move that fails leaves the card as it was.
 * @throws {AppError} `NOT_FOUND` when its project is gone.
 */
export const makeRestoreHome =
  (deps: TrashDeps) =>
  async (frame: Frame, card?: CardPlace): Promise<Change> => {
    if (frame.status !== 'trashed') {
      return undefined;
    }
    const { project } = needSource(deps.projects, frame);
    const to = await homeOf(deps, frame, project);
    const next: Frame = { ...withoutTrashedFrom(frame), status: 'active' };
    const placed = await movePair(deps, { frame, to, next, warn: deps.warn }, (row) => {
      deps.frames.relocate(row, card);
    });
    return { next: placed, rowWritten: true, action: 'restore' };
  };

/** Where a trashed frame goes back to in its own project: the place it left when both files are free there. */
const homeOf = async (
  deps: TrashDeps,
  frame: Frame,
  project: Project,
): Promise<TrashMoveTarget> => {
  const root = project.outputRoot.win;
  const wanted = frame.trashedFrom === undefined ? undefined : pairAt(root, frame.trashedFrom.path);
  if (
    wanted !== undefined &&
    !(await deps.files.exists(wanted.image)) &&
    !(await deps.files.exists(wanted.sidecar))
  ) {
    return wanted;
  }
  // the row's own name does not count as taken: it is this frame's
  const own = wanted === undefined ? undefined : baseNameOf(wanted.image);
  return freePair(deps.files, root, frame, {
    taken: (name) => name !== own && deps.frames.baseNameTaken(project.id, name),
  });
};

/**
 * Refuses a restore without a target when a frame's project was deleted: «Відновити» must ask where to.
 * @throws {AppError} `CONFLICT` (`details` `FramesRestoreRefused`) naming those frames; nothing moved yet.
 */
export const refuseGoneSources = (projects: ProjectRepository, current: readonly Frame[]): void => {
  const gone = current
    .filter((frame) => frame.status === 'trashed' && sourceOf(projects, frame)?.deleted === true)
    .map((frame) => frame.id);
  if (gone.length > 0) {
    const details: Omit<FramesRestoreRefused, 'reason'> = { ids: gone };
    throw conflictRefusal(
      'source-gone',
      `${String(gone.length)} frame(s) come from a deleted project: name a project to restore them into`,
      details,
    );
  }
};

/** Every frame the filter names, paged (newest first). */
export const allFrames = (
  frames: FrameRepository,
  filter: { projectId?: ProjectId; status: Frame['status'] },
): Frame[] => {
  const found: Frame[] = [];
  let cursor: string | undefined;
  do {
    const page = frames.list({ ...filter, limit: MAX_FRAMES_PER_CALL, cursor });
    found.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return found;
};

/**
 * The places below `root` the frames lay before they were trashed (`trashedFrom`): a project's deletion counts their
 * folders as candidates to remove once empty, since trashing leaves them behind.
 */
export const placesBefore = (root: string, frames: readonly Frame[]): string[] =>
  frames.flatMap((frame) =>
    frame.trashedFrom === undefined ? [] : [joinWindows(root, frame.trashedFrom.path)],
  );
