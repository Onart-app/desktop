import { AppError, isMainFrame } from '@onart/contracts';

import { cardRowsOf, planFollow, planRestore, trashedWithCard } from './card-acts.ts';
import { followStub } from './follow-card.ts';
import { keepSealed, openKeep } from './keep-sealed.ts';
import { movePair, relocateThenAnnounce } from './move-pair.ts';
import { inSession, isSessionProject, needFrames } from './frame-lookup.ts';
import { landing } from './relocate-landing.ts';
import { refuseFramesInUse, refuseTrashedInUse } from './refuse-in-use.ts';
import { makeTwins } from './twin-turns.ts';
import { requireProject } from '../../projects/index.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { FollowPlan } from './card-acts.ts';
import type { FollowBase } from './follow-card.ts';
import type { ApplyOptions, Change } from './frame-change.ts';
import type { PreviewEncodes } from './get-preview.ts';
import type { UploadAsset } from './import-asset.ts';
import type { KeepJournal } from './keep-journal.ts';
import type { KeptNames } from './kept-name.ts';
import type { FramesInUse } from './refuse-in-use.ts';
import type { ImportLock } from './import-lock.ts';
import type { AssetRepository, CardPlace, FrameFiles, FrameRepository } from './ports.ts';
import type { Place } from './relocate-landing.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { IdGen } from '../../system/index.ts';
import type { EnsureThread, TurnRepository } from '../../threads/index.ts';
import type {
  Author,
  Frame,
  FrameId,
  FramesChanged,
  PickAction,
  Project,
  ProjectId,
} from '@onart/contracts';

/** What moving frames between projects needs beyond the other frame actions. */
export interface RelocationDeps {
  turns: Pick<TurnRepository, 'findById' | 'insert' | 'listByThread'>;
  /** Makes the target project's `main` thread when it has none yet. */
  ensureThread: EnsureThread;
  /** The studio-wide import lock: a move into a project waits for the imports before it (and the other way round). */
  importLock: ImportLock;
  /**
   * The frames among `ids` that a queued, waiting or running job reads (as a ref, init or mask, or as the source of a
   * post-processing job): a move would pull the file from under it. Queue's `makeFramesInUse`.
   */
  framesInUse: FramesInUse;
  /** Hears what cannot be undone or cleaned: a file left behind in the source folder. Logged by the composition root. */
  warn?: ((message: string, details: Record<string, unknown>) => void) | undefined;
  /** The plain import of a picture into a project (`assets.upload`): the refs of a frame kept from the anonymous session come to its target through it. */
  uploadAsset: UploadAsset;
  /** The record of a keep from the anonymous session in flight: its place is written down before its first file is. */
  keeps: KeepJournal;
  /** The model's short name for a file name (`qwen21`): a frame kept from the anonymous session is named as if just generated. */
  short: KeptNames['short'];
}

/** The parts of the frame actions' own deps the relocation uses. */
export interface RelocationBase extends FollowBase {
  frames: FrameRepository;
  files: FrameFiles;
  /** Makes the twin turns' ids, and the new card ids of a version that leaves its card. */
  ids: IdGen;
  /** Finds the assets a kept frame's request names, and takes back the ones a failed keep imported. */
  assets: Pick<AssetRepository, 'findById' | 'listByProject' | 'findByPath' | 'remove'>;
  projects: Pick<ProjectRepository, 'findById' | 'findTombstone' | 'list'>;
  /** Tells whether the target is the anonymous session's project: nothing enters it from another project. */
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  bus: EventBus;
  previews?: PreviewEncodes | undefined;
  /** The anonymous session's sealed files: a frame leaving the session is opened and written plain into the target. */
  session?: SessionPictures | undefined;
}

/** What `makeRelocation` is built from: the deps, and the two pieces of the actions it runs inside. */
export interface RelocationEnv {
  readonly base: RelocationBase;
  readonly deps: RelocationDeps;
  /** The frame actions' lock: one call at a time. */
  readonly exclusive: <T>(work: () => Promise<T>) => Promise<T>;
  /**
   * The shared loop of the actions: checks every id, applies `change` (lowest position first, so a block that takes the
   * first place of a project keeps its own order; a card's main last, or first with `mainFirst`), indexes, journals and publishes once.
   */
  readonly apply: (
    ids: readonly FrameId[],
    author: Author,
    change: (frame: Frame) => Promise<Change>,
    options?: ApplyOptions,
  ) => Promise<FramesChanged>;
  /** Restores one trashed frame in its own project (today's restore); `leaving` makes a version with no card to return to take a card of its own first. */
  readonly restoreInPlace: (frame: Frame, leaving?: boolean) => Promise<Change>;
}

/**
 * Input of `move`. With `rowOnlyIfGone` a frame whose image file is missing moves in its row alone (the row names the place
 * its image would lie in, as a row whose file the user deleted reads): a workspace delete must finish. A project root
 * that is not there at all (a disk unplugged) is no missing file: the move fails as any other does and every row keeps
 * naming its picture. Only that use case asks for it; the API's `frames.move` never does.
 */
interface MoveInput {
  readonly ids: readonly FrameId[];
  readonly projectId: ProjectId;
  readonly author: Author;
  readonly rowOnlyIfGone?: boolean | undefined;
}

/** Input of `restoreInto`. */
interface RestoreIntoInput {
  readonly ids: readonly FrameId[];
  readonly projectId: ProjectId;
  readonly author: Author;
}

/** The frame actions that change a frame's project. */
export interface Relocation {
  /** `frames.move`: see `makeFrameActions`. */
  readonly move: (input: MoveInput) => Promise<FramesChanged>;
  /** `frames.restore` with a target project. */
  readonly restoreInto: (input: RestoreIntoInput) => Promise<FramesChanged>;
}

/** The frame's image is missing while its project's root is there: one lost file, not a root out of reach. */
const imageIsGone = async (base: RelocationBase, frame: Frame): Promise<boolean> => {
  if (await base.files.exists(frame.files.image.win)) {
    return false;
  }
  const root = base.projects.findById(frame.projectId)?.outputRoot.win;
  return root !== undefined && base.files.exists(root);
};

/**
 * Moves one frame's files into the target root, flat under a free name, and re-indexes it there (`movePair`): waits for
 * its preview encodes first (an encode holds the PNG open). Any failure undoes the files. Returns the frame as it is now,
 * active and without `trashedFrom`. With `rowOnlyIfGone` a missing image (`imageIsGone`) is not moved (the sidecar, when there, is).
 * `place.leave` (a version leaving its card) runs in the step that writes the row, once the files have moved.
 * An image missing from its old place may already lie in the target (a move that crashed after the file moved): see `landing`.
 */
const relocateOne = async (
  env: RelocationEnv,
  frame: Frame,
  place: Place,
  rowOnlyIfGone: boolean,
): Promise<Frame> => {
  const { base, deps } = env;
  await base.previews?.settled(frame.id);
  const imageGone = rowOnlyIfGone && (await imageIsGone(base, frame));
  const sourceGone = !(await base.files.exists(frame.files.image.win));
  const { to, next, adopted } = await landing(base, frame, place, { adopt: sourceGone });
  return movePair(base, { frame, to, next, warn: deps.warn, imageGone, adopted }, (row) => {
    relocateThenAnnounce(base.frames, {
      from: frame,
      to: row,
      announce: place.announce,
      ...(place.card === undefined ? {} : { card: place.card }),
    });
  });
};

/**
 * Refuses a move before any file moves: unknown frames, frames that are not active, and every frame the move takes (the whole card
 * of a frame) that a job still reads. Answers what the move takes.
 */
const assertMovable = (
  env: RelocationEnv,
  ids: readonly FrameId[],
  target: Project,
): FollowPlan => {
  const frames = needFrames(env.base.frames, ids);
  for (const frame of frames) {
    if (frame.status !== 'active') {
      throw new AppError(
        'INVALID_INPUT',
        `Frame ${frame.id} is ${frame.status === 'trashed' ? 'in the trash' : 'deleted for good'}: only active frames move`,
        { details: { id: frame.id, status: frame.status } },
      );
    }
  }
  // a frame of the anonymous session is kept alone (call 8 of the spec): its card stays behind
  const plan = planFollow(env.base.frames, frames, {
    expands: (frame) => !inSession(env.base, frame),
    along: (row) => row.status === 'active',
  });
  const moving = needFrames(env.base.frames, plan.ids).filter((row) => row.projectId !== target.id);
  refuseFramesInUse(
    env.deps.framesInUse,
    moving.map((row) => row.id),
  );
  return plan;
};

/**
 * The target project, read again inside the locks (it may have been deleted while the call waited). A frame of another
 * project may not enter the anonymous session's: only frames leave it.
 * @throws {AppError} `CONFLICT` (`details.reason: 'anonymous'`) for such a frame among `ids`.
 */
const needTarget = (env: RelocationEnv, id: ProjectId, ids: readonly FrameId[]): Project => {
  const target = requireProject(env.base.projects, id);
  const entering = ids.some((frameId) => {
    const frame = env.base.frames.findById(frameId);
    return frame !== undefined && frame.projectId !== target.id;
  });
  if (entering && isSessionProject(env.base.workspaces, target)) {
    throw conflictRefusal('anonymous', 'A frame cannot enter the anonymous session');
  }
  return target;
};

/**
 * What moving to `target` is made of: `relocate` moves a frame with its files, `follow` a trashed or deleted row of a
 * moved card by its row alone (`followStub`). Both name the twin turn of the frame's source turn (`makeTwins`).
 */
const makeInto = (env: RelocationEnv, target: Project, rowOnlyIfGone = false) => {
  const turnFor = makeTwins(env, target);
  const relocate = async (frame: Frame, action?: PickAction, card?: CardPlace): Promise<Change> => {
    const opened = await openKeep(env, frame);
    const { thread, turnId, announce, discard } = await turnFor(frame);
    const place: Place = { target, thread, turnId, announce, card };
    const next =
      opened === undefined
        ? await relocateOne(env, frame, place, rowOnlyIfGone)
        : await keepSealed(env, opened, frame, place).catch(async (error: unknown) => {
            // the refs the turn imported are the session's pictures made plain: none stays for a frame that was not kept
            await discard();
            throw error;
          });
    return { next, rowWritten: true, ...(action === undefined ? {} : { action }) };
  };
  const follow = async (stub: Frame): Promise<void> => {
    const { thread, turnId, announce } = await turnFor(stub);
    await followStub(env.base, stub, { target, thread, turnId, announce }, env.deps.warn);
  };
  return { relocate, follow };
};

/** Moves the stubs of the cards that moved (those not in the target yet), then announces them once, also after a failure. */
const followAll = async (
  env: RelocationEnv,
  stubs: readonly Frame[],
  target: Project,
  follow: (stub: Frame) => Promise<void>,
): Promise<void> => {
  const followed: FrameId[] = [];
  try {
    for (const stub of stubs.filter((one) => one.projectId !== target.id)) {
      await follow(stub);
      followed.push(stub.id);
    }
  } finally {
    if (followed.length > 0) {
      env.base.bus.publish({ type: 'frame.updated', data: { ids: followed } });
    }
  }
};

/**
 * The body of `frames.restore` with a target project, under the locks: the trashed main of a card takes the rows trashed
 * with it, main first, and the card's other rows follow by their rows. A version travels only with its main; alone it leaves its
 * card, also when it goes back to its own project and its card has no active main to take it.
 */
const restoreIntoTarget = async (
  env: RelocationEnv,
  { ids, projectId, author }: RestoreIntoInput,
): Promise<FramesChanged> => {
  const target = needTarget(env, projectId, ids);
  const named = needFrames(env.base.frames, ids);
  const { leaving } = planRestore(env.base.frames, named);
  const plan = planFollow(env.base.frames, named, {
    expands: (frame) => frame.status === 'trashed' && isMainFrame(frame),
    along: trashedWithCard,
  });
  refuseTrashedInUse(env.deps.framesInUse, needFrames(env.base.frames, plan.ids));
  const { relocate, follow } = makeInto(env, target);
  const travelsWithMain = (frame: Frame): boolean =>
    cardRowsOf(env.base.frames, frame).some((row) => isMainFrame(row) && plan.ids.includes(row.id));
  const leaves = (frame: Frame): boolean =>
    !isMainFrame(frame) &&
    (frame.projectId === target.id ? leaving.has(frame.id) : !travelsWithMain(frame));
  const restored = await env.apply(
    plan.ids,
    author,
    (frame) => {
      if (frame.status !== 'trashed') {
        return Promise.resolve(undefined);
      }
      if (frame.projectId === target.id) {
        return env.restoreInPlace(frame, leaves(frame));
      }
      return relocate(
        frame,
        'restore',
        leaves(frame) ? { id: env.base.ids.next('card'), main: true } : undefined,
      );
    },
    { mainFirst: true, report: ids },
  );
  await followAll(env, plan.stubs, target, follow);
  return restored;
};

/** The body of `frames.move`, under the locks: the whole card of every frame asked for (`assertMovable`), the main last. */
const moveToTarget = async (
  env: RelocationEnv,
  { ids, projectId, author, rowOnlyIfGone }: MoveInput,
): Promise<FramesChanged> => {
  const target = needTarget(env, projectId, ids);
  const plan = assertMovable(env, ids, target);
  const { relocate, follow } = makeInto(env, target, rowOnlyIfGone === true);
  const moved = await env.apply(
    plan.ids,
    author,
    (frame) => (frame.projectId === target.id ? Promise.resolve(undefined) : relocate(frame)),
    { report: ids },
  );
  await followAll(env, plan.stubs, target, follow);
  return moved;
};

/**
 * Builds the two actions that change a frame's project. Both run `importLock.run(target)` outside
 * the actions' lock (the order `projects.delete` follows too), read the target again inside, and make one twin turn
 * per source turn in the target's `main` thread (`makeTwins`). `move` takes active frames only and refuses while a job
 * reads one of them; `restoreInto` takes trashed frames straight from `_trash\` into the target (no detour through
 * the old place, so an occupied old place is no `CONFLICT`), journals `restore` with the new thread, and leaves a
 * frame of the target's own project to today's restore. A frame of a card takes the card with it.
 */
export const makeRelocation = (env: RelocationEnv): Relocation => ({
  move: (input) =>
    env.deps.importLock.run(input.projectId, () => env.exclusive(() => moveToTarget(env, input))),
  restoreInto: (input) =>
    env.deps.importLock.run(input.projectId, () =>
      env.exclusive(() => restoreIntoTarget(env, input)),
    ),
});
