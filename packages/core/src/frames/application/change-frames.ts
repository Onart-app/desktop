import { AppError, isMainFrame } from '@onart/contracts';

import { planCardAct, planRestore, trashedWithCard } from './card-acts.ts';
import { favoriteChange, lowestFirstOf, normalizeComment, voteChange } from './frame-change.ts';
import { inSession, markedIds, needFrames, refuseInSession, unique } from './frame-lookup.ts';
import { endTombstone, endTombstones } from './end-tombstones.ts';
import { makeFrameLock } from './frame-lock.ts';
import { makeArrangeFrames } from './arrange-frames.ts';
import { makeCropActions } from './crop-actions.ts';
import { makeDetachFrame } from './detach-frame.ts';
import { makeDuplicateFrames } from './duplicate-frames.ts';
import { makeOrderFrames } from './order-frames.ts';
import { makePurge, makePurgeProject } from './purge-frames.ts';
import { inUseOf, refuseFramesInUse, refuseTrashedInUse } from './refuse-in-use.ts';
import { makeRelocation } from './relocate-frames.ts';
import { makeSetMain } from './set-main.ts';
import { allFrames, makeRestoreHome, makeTrashPlanned, refuseGoneSources } from './trash-frames.ts';

import type { CheckCrop } from './crop-actions.ts';
import type { PrepareCropCanvas } from './crop-canvas.ts';
import type { CropFrame } from './crop-frame.ts';
import type { UploadAsset } from './import-asset.ts';
import type { DetachFrame } from './detach-frame.ts';
import type { DuplicateFrames } from './duplicate-frames.ts';
import type { ApplyOptions, Change } from './frame-change.ts';
import type { FrameLock } from './frame-lock.ts';
import type { PurgeDeps, PurgeFrames, PurgeProject } from './purge-frames.ts';
import type { RelocationDeps } from './relocate-frames.ts';
import type { SetMainFrame } from './set-main.ts';
import type { FrameBytes, FrameRepository } from './ports.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { IdGen } from '../../system/index.ts';
import type {
  Author,
  Frame,
  FrameId,
  FramesArrangeInput,
  FramesArranged,
  FramesOrderInput,
  Project,
  ProjectId,
  Vote,
} from '@onart/contracts';

/** What the frame actions need: the purge's (and the trash's), and what moving frames between projects needs. */
interface FrameActionsDeps extends PurgeDeps {
  /** Makes the ids of the new cards a version gets when it leaves its card and of the twin turns a move makes. */
  ids: IdGen;
  /**
   * What moving frames between projects needs: without it `moveFrames` and a restore into another project
   * answer `INTERNAL`, and `trashFrames` checks no job's reads (`framesInUse` lives here). The server always wires it.
   */
  relocation?: RelocationDeps | undefined;
  /**
   * The anonymous session's sealed files: a frame leaving the session by a move is opened and written plain into
   * the target, and its sealed previews go with it or with a purge. Absent: no session frame is sealed.
   */
  session?: SessionPictures | undefined;
  /**
   * The reader of stored pictures: `frames.crop` cuts its rectangle from what it reads. Without it `cropFrame` answers `INTERNAL`;
   * the server always wires it.
   */
  bytes?: Pick<FrameBytes, 'read'> | undefined;
  /**
   * Stores the canvas and the mask of a `frames.crop` that a model draws as assets. Without it `cropCanvas` answers `INTERNAL`; the
   * server always wires it.
   */
  uploadAsset?: UploadAsset | undefined;
  /**
   * The lock the actions run under. The composition root hands it to `saveFrame` too, so a job's new version is inserted (and the
   * main passed on) between two actions, never in the middle of one. Absent: the actions keep a lock of their own.
   */
  lock?: FrameLock | undefined;
}

/** Input of `frames.vote`. */
interface VoteFramesInput {
  readonly ids: readonly FrameId[];
  /** The vote to put on every frame; `null` clears it. */
  readonly vote: Vote | null;
  /** Who acts; `user` when absent. */
  readonly author?: Author | undefined;
}

/** Input of `frames.restore`, `frames.move` and the ones that name frames and who acts. */
interface FramesIdsInput {
  readonly ids: readonly FrameId[];
  /** Who acts; `user` when absent. */
  readonly author?: Author | undefined;
}

/** Input of `frames.trash`: the main of a card takes its whole card unless `versionOnly`. */
interface TrashFramesInput extends FramesIdsInput {
  readonly versionOnly?: boolean | undefined;
}

/** Input of `frames.favorite`: `favorite` puts every frame in «Обране» (`false` takes it out). */
interface FavoriteFramesInput extends FramesIdsInput {
  readonly favorite: boolean;
}

/** Input of `frames.restore`: `projectId` restores into that project instead of each frame's own. */
interface RestoreFramesInput extends FramesIdsInput {
  readonly projectId?: ProjectId | undefined;
}

/** Input of `frames.move`; `rowOnlyIfGone` is the workspace delete's alone (see `makeRelocation`). */
interface MoveFramesInput extends FramesIdsInput {
  readonly projectId: ProjectId;
  readonly rowOnlyIfGone?: boolean | undefined;
}

/** Input of `frames.comment`. */
interface CommentFrameInput {
  readonly id: FrameId;
  /** The new comment; `null` or a text of spaces deletes it. */
  readonly comment: string | null;
  /** Who acts; `user` when absent. */
  readonly author?: Author | undefined;
}

/** The frames as they are now, in request order. */
interface FramesChanged {
  readonly items: Frame[];
}

/** Answers `frames.vote`. */
export type VoteFrames = (input: VoteFramesInput) => Promise<FramesChanged>;
/** Answers `frames.favorite`. */
export type FavoriteFrames = (input: FavoriteFramesInput) => Promise<FramesChanged>;
/** Answers `frames.trash`. */
export type TrashFrames = (input: TrashFramesInput) => Promise<FramesChanged>;
/** Answers `frames.restore`. */
export type RestoreFrames = (input: RestoreFramesInput) => Promise<FramesChanged>;
/** Answers `frames.move`. */
export type MoveFrames = (input: MoveFramesInput) => Promise<FramesChanged>;
export type { DuplicateFrames } from './duplicate-frames.ts';
export type { DetachFrame } from './detach-frame.ts';
export type { CropFrame } from './crop-frame.ts';
/** Answers `frames.order`. */
export type OrderFrames = (input: FramesOrderInput) => Promise<FramesChanged>;
/** Answers `frames.arrange`. */
export type ArrangeFrames = (input: FramesArrangeInput) => Promise<FramesArranged>;

/** Answers `frames.comment`. */
export type CommentFrame = (input: CommentFrameInput) => Promise<Frame>;

/** The use cases `makeFrameActions` builds, named like the router's deps. */
export interface FrameActions {
  commentFrame: CommentFrame;
  voteFrames: VoteFrames;
  favoriteFrames: FavoriteFrames;
  trashFrames: TrashFrames;
  restoreFrames: RestoreFrames;
  moveFrames: MoveFrames;
  orderFrames: OrderFrames;
  /** `frames.duplicate`: a copy of each frame beside it, right after it in the project's order, under the actions' lock. */
  duplicateFrames: DuplicateFrames;
  /** `frames.crop`: a rectangle of a frame's picture as a child frame beside it, at once, under the actions' lock. */
  cropFrame: CropFrame;
  /**
   * The canvas of a `frames.crop` a model draws (a margin to draw, or a redraw): the source's picture scaled and padded or cut,
   * and its mask, stored as assets of the source's project, under the actions' lock. The source is only read.
   */
  cropCanvas: PrepareCropCanvas;
  /** What `frames.crop` refuses before it judges a rectangle or a model: an unknown or inactive frame and one of the anonymous session. */
  cropCheck: CheckCrop;
  /** `frames.arrange`: a project's whole order, time order or as it was. */
  arrangeFrames: ArrangeFrames;
  purgeFrames: PurgeFrames;
  /** `frames.setMain`: a version becomes its card's main, under the actions' lock. */
  setMainFrame: SetMainFrame;
  /** `frames.detach`: a version leaves its card as an image of its own, right after the card, under the actions' lock. */
  detachFrame: DetachFrame;
  /**
   * The files of a project being deleted (`projects.delete`): runs under the actions' lock and takes the `Project`
   * itself, because by then it is closed and no lookup finds it. With `emptied` (a workspace delete, whose frames have
   * moved out) an active frame refuses `CONFLICT` `busy` before any file goes.
   */
  purgeProject: PurgeProject;
  /**
   * The frames of a project being sent to the trash (`projects.delete` without `purge`): runs under the actions' lock and
   * takes the `Project` itself, because by then it is closed and no lookup finds it. Every active frame enters the trash as
   * `frames.trash` takes it (whole cards, at the act's time `at`, journaled for `author`, `frame.updated`), unless a job reads one
   * (`CONFLICT` `in-use`, nothing moves). Answers what brings the act's rows back (`frames.restore`, `MAX_FRAMES_PER_CALL` at a
   * time): each card by its main, which takes the versions trashed with it, so no chunk can split a card. A failure midway leaves the
   * frames already trashed in the trash; a retry with the same `at` finishes and answers for them too.
   */
  trashProject: (project: Project, act: { at: number; author: Author }) => Promise<FrameId[]>;
  /**
   * Ends a tombstone that holds nothing in the trash, under the actions' lock: its rows go, and a soft one's asset files and empty
   * folders. For the workspace removal and the start-up sweep; a purge or a restore ends its own.
   */
  endTombstone: (id: ProjectId) => Promise<void>;
  /**
   * Runs `work` under the actions' lock, so no frame action writes meanwhile: for a writer of every frame's paths that is not
   * a frame action (`projects.relocate`); the import lock is taken before it.
   */
  exclusive: <T>(work: () => Promise<T>) => Promise<T>;
}

const isActive = (frame: Frame): boolean => frame.status === 'active';

/**
 * Refuses a trash before any frame moves: a session frame, or an active frame a queued or running job reads (the
 * check `frames.move` makes). A frame already in the trash stays where it is, so a job reading it blocks nothing.
 * @throws {AppError} `NOT_FOUND`; `CONFLICT` (`anonymous` or `in-use`).
 */
const refuseTrash = (deps: FrameActionsDeps, ids: readonly FrameId[], author: Author): void => {
  refuseInSession(deps, ids, author);
  const active = needFrames(deps.frames, ids).filter(isActive);
  refuseFramesInUse(
    inUseOf(deps),
    active.map((frame) => frame.id),
  );
};

/**
 * Builds the shared loop: checks every id, applies `change` to each frame in turn (lowest position first, so a block that
 * takes the first place of a project keeps its own order; inside a card its main last, or first with `mainFirst`), indexes and
 * journals what changed (one `pick.changed` per journal entry) and publishes one `frame.updated` (also when a later frame fails).
 * It answers the frames of `report` (default `ids`): an act that takes a card's other rows along answers for the frames asked for.
 */
const makeApply =
  ({ frames, journal, bus, clock }: FrameActionsDeps) =>
  async (
    ids: readonly FrameId[],
    author: Author,
    change: (frame: Frame) => Promise<Change>,
    { mainFirst = false, report = ids, carry = false }: ApplyOptions = {},
  ): Promise<FramesChanged> => {
    const current = needFrames(frames, ids).map((frame) => {
      if (frame.status === 'purged') {
        throw new AppError('INVALID_INPUT', `Frame ${frame.id} was deleted for good`, {
          details: { id: frame.id, status: 'purged' },
        });
      }
      return frame;
    });
    const changed: FrameId[] = [];
    try {
      for (const frame of lowestFirstOf(frames, current, mainFirst)) {
        const result = await change(frame);
        if (result !== undefined) {
          if (result.rowWritten !== true) {
            frames.update(result.next);
          }
          if (result.action !== undefined) {
            const entry = journal.append({
              frameId: frame.id,
              threadId: result.next.threadId,
              action: result.action,
              author,
              at: clock.now().toISOString(),
              ...(result.comment === undefined ? {} : { comment: result.comment }),
            });
            bus.publish({ type: 'pick.changed', data: entry });
          }
          changed.push(frame.id);
        }
      }
    } finally {
      if (changed.length > 0) {
        bus.publish({
          type: 'frame.updated',
          data: {
            ids: changed,
            ...(carry ? { frames: changed.flatMap((id) => frames.findById(id) ?? []) } : {}),
          },
        });
      }
    }
    return { items: unique(report).flatMap((id) => frames.findById(id) ?? []) };
  };

/** A vote or a star: marks on the card's main, under the actions' lock, announced with the rows themselves (`carry`). */
const makeMark =
  (deps: FrameActionsDeps, exclusive: FrameLock, apply: ReturnType<typeof makeApply>) =>
  (ids: readonly FrameId[], author: Author, change: (frame: Frame) => Promise<Change>) =>
    exclusive(() => {
      refuseInSession(deps, ids, author);
      return apply(markedIds(deps.frames, ids), author, change, { carry: true });
    });

/** The body of `frames.comment`: the text is trimmed, the same text again is no change, and the card's main carries it. */
const makeCommentFrame =
  (
    frames: FrameRepository,
    exclusive: FrameLock,
    apply: ReturnType<typeof makeApply>,
  ): CommentFrame =>
  async ({ id, comment, author = 'user' }) => {
    const text = normalizeComment(comment);
    const { items } = await exclusive(() =>
      apply(
        markedIds(frames, [id]),
        author,
        (frame) =>
          Promise.resolve(
            (frame.comment ?? null) === text
              ? undefined
              : { next: { ...frame, comment: text }, action: 'comment', comment: text },
          ),
        { carry: true },
      ),
    );
    const [frame] = items;
    if (frame === undefined) {
      throw new AppError('INTERNAL', `Frame ${id} vanished after its comment`);
    }
    return frame;
  };

/**
 * Builds the restore in place of one trashed frame (`makeRestoreHome`). `leaving` is a version whose card has no active main to take it
 * back: it takes a card of its own first, so it comes back as the main of that card.
 */
const makeRestoreOne = (deps: FrameActionsDeps) => {
  const restoreHome = makeRestoreHome(deps);
  return (frame: Frame, leaving = false): Promise<Change> =>
    restoreHome(frame, leaving ? { id: deps.ids.next('card'), main: true } : undefined);
};

/**
 * The trash of `frames.trash` for a caller that holds the lock already (`trashLocked`), and the first step of `frames.purge { active }`
 * (`trashActive`): the active frames named go to the trash with every refusal the trash has; a session frame has no trash and a
 * trashed one is past it, so the purge takes those as they stand.
 */
const makeTrashing = (deps: FrameActionsDeps, apply: ReturnType<typeof makeApply>) => {
  const { frames } = deps;
  const trashLocked: TrashFrames = ({ ids, versionOnly = false, author = 'user' }) => {
    const plan = planCardAct(frames, needFrames(frames, ids), versionOnly, isActive);
    refuseTrash(deps, plan.ids, author);
    return apply(plan.ids, author, makeTrashPlanned(deps, plan, deps.clock.now().getTime()), {
      report: ids,
    });
  };
  const trashActive = async ({
    ids,
    versionOnly,
  }: {
    ids: readonly FrameId[];
    versionOnly?: boolean | undefined;
  }): Promise<void> => {
    const live = needFrames(frames, ids).filter(
      (frame) => isActive(frame) && !inSession(deps, frame),
    );
    if (live.length > 0) {
      await trashLocked({ ids: live.map((frame) => frame.id), versionOnly });
    }
  };
  return { trashLocked, trashActive };
};

/** Builds the body of `trashProject` (its TSDoc says what it does). */
const makeTrashProjectFrames =
  (deps: FrameActionsDeps, apply: ReturnType<typeof makeApply>): FrameActions['trashProject'] =>
  async (project, { at, author }) => {
    const active = allFrames(deps.frames, { projectId: project.id, status: 'active' });
    const plan = planCardAct(deps.frames, active, false, isActive);
    refuseFramesInUse(inUseOf(deps), plan.ids);
    await apply(plan.ids, author, makeTrashPlanned(deps, plan, at, project));
    return allFrames(deps.frames, { projectId: project.id, status: 'trashed' })
      .filter((row) => row.trashedAt === at && (isMainFrame(row) || !trashedWithCard(row)))
      .map((row) => row.id);
  };

/** The projects the frames of `ids` belong to now (read before a restore moves them). */
const projectsOf = (frames: FrameRepository, ids: readonly FrameId[]): ProjectId[] =>
  unique(ids).flatMap((id) => {
    const frame = frames.findById(id);
    return frame === undefined ? [] : [frame.projectId];
  });

/**
 * Builds `frames.vote`, `frames.favorite` (not a pick, never journaled), `frames.trash`, `frames.restore`,
 * `frames.comment` and `frames.purge`. Each call first checks that every id exists (`NOT_FOUND`,
 * nothing changes then), then changes the frames one by one; a frame already in the wanted state is left alone and not
 * journaled. Every change is appended to the pick journal (and published as `pick.changed`), and one `frame.updated`
 * event names the frames that changed. A comment is trimmed; an empty one deletes it (`comment: null` in the journal);
 * the same text again is no change.

 * A project's frames have an own order: `orderFrames` places a block first, last or by an anchor under the same
 * lock; a frame that comes back from the trash, or moves in from another project, takes the first place (the repository
 * does it in its statement), a block in the order its frames already had.

 * A vote, a favourite, a comment or a place naming a version of a card acts on the card's main, the one row that holds the marks. `setMainFrame` passes a card's main to another of its versions under the same lock (`makeSetMain`); a job's new
 * version is inserted under that lock too (`deps.lock`, shared with `saveFrame`).

 * Trash moves the PNG and its sidecar flat into the trash root (`<gallery>\_trash`, the anonymous session's own) under one free name and records `trashedFrom`; restore moves them back to `trashedFrom` when it is free,
 * else flat in the root under a free name. Files are moved, never deleted or overwritten; a frame's files move
 * together (the first goes back when the second cannot move), the sidecar is rewritten with the new `files`, and only
 * then is the index updated. The four actions share one lock, so two calls never move the same file at once.

 * `moveFrames` and a restore with a target project change a frame's project (`relocate-frames.ts`): the
 * files go to the target's root, the sidecar is rewritten, the row relocated, and a twin of the source turn is
 * made in the target's `main` thread. They take the import lock of the target before this lock. A frame of a deleted
 * project (a tombstone) is restored only that way (`CONFLICT` `source-gone` without a target), and the tombstone ends
 * with its last trashed frame, restored or purged.

 * Purge and `purgeProject` are the deletions for good: purge removes the PNG, the sidecar and the cached previews of
 * frames that are in the trash and marks their rows `purged` (the row stays: history, jobs, journal). The paths come
 * from the rows, the two files are proven to lie in the frame's trash before anything is deleted, a missing file is
 * fine (a retry after a failure). A purged frame answers `INVALID_INPUT` to every other action. `purgeProject` (the
 * files of `projects.delete`) shares the lock and takes the closed project itself. A frame whose project is gone (not
 * a tombstone) answers `NOT_FOUND` to trash and restore, and `frames.purge { all }` skips it.

 * The anonymous session's frames take no vote, favourite or trash (`CONFLICT`, `details.reason: 'anonymous'`,
 * nothing changes); their delete is `purge`, which takes them while active, proves their paths below the project's root
 * (they have no trash) and journals nothing.
 * A trash is refused like a move while a queued or running job reads the frame (`CONFLICT` `in-use`, nothing moves).
 * @throws {AppError} `NOT_FOUND` for an unknown frame or a missing PNG, `CONFLICT` when a target file exists, a
 * source is gone, a job reads a frame being trashed or a session frame is voted, favourited or trashed, `INVALID_INPUT` for a comment over 1000 characters, for a purged frame, and for a purge of an
 * active frame, `INTERNAL` for a purge path outside the trash.
 */
export const makeFrameActions = (deps: FrameActionsDeps): FrameActions => {
  const { frames, projects } = deps;
  const exclusive = deps.lock ?? makeFrameLock();
  const apply = makeApply(deps);
  const mark = makeMark(deps, exclusive, apply);
  const purge = makePurge(deps);
  const purgeProject = makePurgeProject(deps);
  const trashProjectFrames = makeTrashProjectFrames(deps, apply);
  const orderFrames = makeOrderFrames(deps);
  const arrangeFrames = makeArrangeFrames(deps);
  const setMain = makeSetMain(deps);
  const detach = makeDetachFrame(deps);
  const restoreOne = makeRestoreOne(deps);
  const relocation =
    deps.relocation === undefined
      ? undefined
      : makeRelocation({
          base: deps,
          deps: deps.relocation,
          exclusive,
          apply,
          restoreInPlace: restoreOne,
        });
  const needRelocation = () => {
    if (relocation === undefined) {
      throw new AppError('INTERNAL', 'This studio cannot move frames between projects');
    }
    return relocation;
  };
  const { trashLocked, trashActive } = makeTrashing(deps, apply);
  const restoreFrames: RestoreFrames = async ({ ids, projectId, author = 'user' }) => {
    const sources = projectsOf(frames, ids);
    try {
      return projectId === undefined
        ? await exclusive(() => {
            const named = needFrames(frames, ids);
            refuseGoneSources(projects, named);
            const plan = planRestore(frames, named);
            refuseTrashedInUse(inUseOf(deps), needFrames(frames, plan.ids));
            const change = (frame: Frame) => restoreOne(frame, plan.leaving.has(frame.id));
            return apply(plan.ids, author, change, { mainFirst: true, report: ids });
          })
        : await needRelocation().restoreInto({ ids, projectId, author });
    } finally {
      await exclusive(() => endTombstones(deps, sources));
    }
  };
  return {
    commentFrame: makeCommentFrame(frames, exclusive, apply),
    voteFrames: ({ ids, vote, author = 'user' }) =>
      mark(ids, author, (frame) => Promise.resolve(voteChange(frame, vote))),
    favoriteFrames: ({ ids, favorite, author = 'user' }) =>
      mark(ids, author, favoriteChange(favorite)),
    trashFrames: (input) => exclusive(() => trashLocked(input)),
    restoreFrames,
    moveFrames: async ({ ids, projectId, author = 'user', rowOnlyIfGone }) =>
      await needRelocation().move({ ids, projectId, author, rowOnlyIfGone }),
    orderFrames: (input) => exclusive(() => Promise.try(() => ({ items: orderFrames(input) }))),
    duplicateFrames: makeDuplicateFrames({ ...deps, lock: exclusive }),
    ...makeCropActions(deps, exclusive),
    arrangeFrames: (input) => exclusive(() => Promise.try(() => arrangeFrames(input))),
    purgeFrames: (input) =>
      exclusive(async () => {
        if ('ids' in input && input.active === true) {
          await trashActive(input);
        }
        return purge(input);
      }),
    setMainFrame: (input) => exclusive(() => setMain(input)),
    detachFrame: (input) => exclusive(() => detach(input)),
    purgeProject: (project, options) => exclusive(() => purgeProject(project, options)),
    endTombstone: (id) => exclusive(() => endTombstone(deps, id)),
    trashProject: (project, act) => exclusive(() => trashProjectFrames(project, act)),
    exclusive,
  };
};
