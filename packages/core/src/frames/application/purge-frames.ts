import { AppError, cardIdOf, isMainFrame } from '@onart/contracts';

import { joinWindows } from '../domain/frame-name.ts';
import { PREVIEW_SIZES, previewFileName } from '../domain/preview.ts';
import { sessionPreviewName } from '../domain/session-frame.ts';
import { assertBelow } from '../domain/trash-path.ts';
import { conflictRefusal } from '../../system/index.ts';
import { cardRowsOf, heirOf, planCardAct, trashedWithCard } from './card-acts.ts';
import { clearProjectFolders, ownRefFiles } from './deletion-parts.ts';
import { journalPurge } from './frame-change.ts';
import { inSession, needFrames } from './frame-lookup.ts';
import { inUseOf, refuseTrashedInUse } from './refuse-in-use.ts';
import { handingOver } from './set-main.ts';
import { endTombstones } from './end-tombstones.ts';
import {
  reachablePart,
  refuseForgetReachable,
  refuseUnreachableDeletion,
  refuseVanishedVolume,
} from './purge-reach.ts';
import { allFrames, needSource, placesBefore, proveTrashed, sourceOf } from './trash-frames.ts';

import type { PreviewEncodes } from './get-preview.ts';
import type { RelocationDeps } from './relocate-frames.ts';
import type { AssetRepository, FrameFiles, FrameRepository, PickJournal } from './ports.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { TrashDeps } from './trash-frames.ts';
import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Clock } from '../../system/index.ts';
import type {
  CardId,
  Frame,
  FrameId,
  FramesPurged,
  FramesPurgeInput,
  FramesPurgeRefused,
  Project,
  WorkspaceId,
} from '@onart/contracts';

/**
 * What the purge needs: the trash's deps (frames, files, projects and tombstones, where the trash lies), plus the
 * journal, the imported images and the preview cache. `workspaces` (from the trash's deps) also tells which frames
 * belong to the anonymous session: they take no vote, favourite or trash, and `purge` is their delete.
 */
export interface PurgeDeps extends TrashDeps {
  journal: PickJournal;
  /** The imported images: `purgeProject` deletes a project's reference files by them. */
  assets: AssetRepository;
  bus: EventBus;
  clock: Clock;
  /** The preview cache, `data\cache\thumbs`: a purged frame's previews go with it. */
  thumbsDir: string;
  /** Where the anonymous session's sealed previews lie: a session frame's previews go from there, not from `thumbsDir`. */
  session?: Pick<SessionPictures, 'previewsRoot'> | undefined;
  /** The preview encodes in progress (the same registry as `makeGetPreview`): a purge waits for a frame's own. */
  previews?: PreviewEncodes | undefined;
  /**
   * Which frames a live job reads (the frame actions' `relocation`): a trashed frame it reads is not purged. Absent: none is read.
   */
  relocation?: Pick<RelocationDeps, 'framesInUse'> | undefined;
}

/** Answers `frames.purge`: how many frames lost their files in this call, and which. */
export type PurgeFrames = (input: FramesPurgeInput) => Promise<FramesPurged>;

/**
 * Answers the project deletion's file part: how many frames lost their files, how many asset files went, and how many
 * trashed frames were kept for the project's tombstone (always 0 in the anonymous session).
 */
export type PurgeProject = (
  project: Project,
  options?: { readonly emptied?: boolean },
) => Promise<{ frames: number; assets: number; kept: number }>;

/**
 * Every trashed frame of every project of the workspace, newest first (`frames.purge { all: true, workspaceId }`), a deleted
 * project's (a tombstone's) too. A frame whose project is not found (it is being deleted: closed) is skipped; `purgeProject`
 * takes its files.
 */
const allTrashed = (
  frames: FrameRepository,
  projects: ProjectRepository,
  workspaceId: WorkspaceId,
): Frame[] =>
  allFrames(frames, { status: 'trashed' }).filter(
    (frame) => sourceOf(projects, frame)?.project.workspaceId === workspaceId,
  );

/** The files a frame loses when it is purged, in the order they go. */
interface PurgeTargets {
  /** The sidecar and the image, proven by the caller's test (`proveTrashed` for a trashed frame, `assertBelow` the root for an active one). */
  readonly originals: string[];
  /** The previews in the cache, named from the frame's id. */
  readonly previews: string[];
}

/** A proof that `path` may be deleted: returns it, or throws `INTERNAL`. */
type Prove = (path: string) => string;

/** The cache files a normal frame's previews are, named from its id. */
const cachedPreviews = (thumbsDir: string, frame: Frame): string[] =>
  PREVIEW_SIZES.map((size) => joinWindows(thumbsDir, previewFileName(frame.id, size)));

/** The previews of a frame of the anonymous session: sealed files in the session's own folder (the cache's when none is wired). */
const sealedPreviews = (
  { session, thumbsDir }: Pick<PurgeDeps, 'session' | 'thumbsDir'>,
  project: Project,
  frame: Frame,
): string[] => {
  if (session === undefined) {
    return cachedPreviews(thumbsDir, frame);
  }
  const folder = session.previewsRoot(project);
  return PREVIEW_SIZES.map((size) => joinWindows(folder, sessionPreviewName(frame.id, size)));
};

/**
 * The files a frame loses when it is purged. Paths come only from the frame's row, each through `prove`; a path that fails
 * it is left out when no file lies there (such a frame is purged in its row alone; nothing is deleted at
 * that path), and refuses the purge when one does. `previews` are the frame's preview files, deleted with it.
 */
const purgeTargets = async (
  files: Pick<FrameFiles, 'exists'>,
  prove: Prove,
  previews: string[],
  frame: Frame,
): Promise<PurgeTargets> => {
  const originals: string[] = [];
  for (const path of [frame.files.sidecar.win, frame.files.image.win]) {
    try {
      originals.push(prove(path));
    } catch (error) {
      if (await files.exists(path)) {
        throw error;
      }
    }
  }
  return { originals, previews };
};

/** An active frame's purge targets: its files proven below its project's root (a session frame, a project's deletion). */
const belowRoot = (
  deps: Pick<PurgeDeps, 'files'>,
  root: string,
  frame: Frame,
  previews: string[],
): Promise<PurgeTargets> =>
  purgeTargets(deps.files, (path) => assertBelow(root, path), previews, frame);

/**
 * Deletes one frame's files and marks its row `purged`: waits for its preview encodes already running, deletes the
 * sidecar and the image (an encode that starts now has no source and writes nothing), waits again for those that
 * began before, deletes the previews, and only then updates the row, so no WebP is left behind and a failure leaves
 * the frame as it was to retry.
 */
const makePurgeOne =
  ({ frames, files, previews }: PurgeDeps) =>
  async (frame: Frame, targets: PurgeTargets): Promise<void> => {
    // an encode holds the PNG open (Windows would refuse the delete) and would write a WebP after the cleanup
    await previews?.settled(frame.id);
    for (const target of targets.originals) {
      await files.remove(target);
    }
    await refuseVanishedVolume(files, frame, targets.originals);
    await previews?.settled(frame.id);
    for (const target of targets.previews) {
      await files.remove(target);
    }
    frames.update({ ...frame, status: 'purged' });
  };

/** A trashed frame's purge targets: its files proven in its project's trash (a live project's or a tombstone's). */
const trashedTargets = (deps: PurgeDeps, frame: Frame): Promise<PurgeTargets> =>
  purgeTargets(
    deps.files,
    proveTrashed(deps, needSource(deps.projects, frame).project),
    cachedPreviews(deps.thumbsDir, frame),
    frame,
  );

/** A session frame's purge targets: it has no trash, so its files are proven below its project's root. */
const sessionTargets = (deps: PurgeDeps, frame: Frame): Promise<PurgeTargets> => {
  const { project } = needSource(deps.projects, frame);
  return belowRoot(deps, project.outputRoot.win, frame, sealedPreviews(deps, project, frame));
};

/**
 * Steps that may fail one after another: `attempt` runs one and keeps the first failure, so the steps after it still run, and
 * `rethrow` throws that failure once they have (a locked file stops nothing else from going).
 */
const keepFirstFailure = () => {
  let first: { readonly error: unknown } | undefined;
  return {
    /** Runs `work`; true when it went through, false when it failed. */
    attempt: async (work: () => Promise<unknown>): Promise<boolean> => {
      try {
        await work();
        return true;
      } catch (error) {
        first ??= { error };
        return false;
      }
    },
    /** Throws the first failure, when there was one. */
    rethrow: (): void => {
      if (first !== undefined) {
        throw first.error instanceof Error ? first.error : new Error(String(first.error));
      }
    },
  };
};

/** `frames` with every main after the versions: a failure midway then leaves a card with its main, and the retry finishes it. */
const versionsFirst = (frames: readonly Frame[]): Frame[] =>
  frames.toSorted((a, b) => Number(isMainFrame(a)) - Number(isMainFrame(b)));

/**
 * The frames a `frames.purge` call takes, versions first: `all` takes every trashed row as it stands. The main of a
 * trashed card takes the rows trashed with it, the main of a session card (no trash) every active row of it, unless
 * `versionOnly`: then it goes alone and a session main hands its card to its heir (`heirs`) first.
 */
const scopeOf = (
  deps: PurgeDeps,
  input: FramesPurgeInput,
): { current: Frame[]; heirs: ReadonlyMap<FrameId, FrameId> } => {
  const { frames, projects } = deps;
  if ('all' in input) {
    // a frame a live job reads stays in the trash: emptying it is no reason to refuse the rest
    const trashed = allTrashed(frames, projects, input.workspaceId);
    const read = new Set(inUseOf(deps)(trashed.map((row) => row.id)));
    return {
      current: versionsFirst(trashed.filter((row) => !read.has(row.id))),
      heirs: new Map(),
    };
  }
  const takes = (row: Frame): boolean =>
    inSession(deps, row) ? row.status === 'active' : trashedWithCard(row);
  const named = needFrames(frames, input.ids);
  const plan = planCardAct(frames, named, input.versionOnly === true, takes);
  const current = needFrames(frames, plan.ids);
  const heirs = new Map(
    [...plan.heirs].filter(([id]) => current.some((one) => one.id === id && inSession(deps, one))),
  );
  return { current: versionsFirst(current), heirs };
};

/** Refuses a purge that names a live frame outside the anonymous session, which alone has no trash. @throws {AppError} `INVALID_INPUT`. */
const refuseLive = (current: readonly Frame[], session: ReadonlySet<Frame>): void => {
  const active = current.filter((frame) => frame.status === 'active' && !session.has(frame));
  if (active.length > 0) {
    const details: FramesPurgeRefused = {
      reason: 'not-trashed',
      ids: active.map((frame) => frame.id),
    };
    throw new AppError(
      'INVALID_INPUT',
      `Only frames in the trash can be deleted for good; ${String(active.length)} still active`,
      { details },
    );
  }
};

/** The files each frame of a purge loses, every path proven before anything is deleted. */
const purgePlan = async (
  deps: PurgeDeps,
  current: readonly Frame[],
  session: ReadonlySet<Frame>,
): Promise<{ frame: Frame; targets: PurgeTargets }[]> => {
  const plan: { frame: Frame; targets: PurgeTargets }[] = [];
  for (const frame of current) {
    if (frame.status === 'trashed' || (frame.status === 'active' && session.has(frame))) {
      const targets =
        frame.status === 'active' ? sessionTargets(deps, frame) : trashedTargets(deps, frame);
      plan.push({ frame, targets: await targets });
    }
  }
  return plan;
};

/** The plan of a `forget`: no file of a frame is touched, only its previews go. A purged row has nothing to forget. */
const forgetPlan = (
  deps: PurgeDeps,
  current: readonly Frame[],
): { frame: Frame; targets: PurgeTargets }[] =>
  current
    .filter((frame) => frame.status !== 'purged')
    .map((frame) => ({
      frame,
      targets: {
        originals: [],
        previews: inSession(deps, frame)
          ? sealedPreviews(deps, needSource(deps.projects, frame).project, frame)
          : cachedPreviews(deps.thumbsDir, frame),
      },
    }));

/** The plan of a `forget` once every frame in it is proven to lie on a drive that is not there (`refuseForgetReachable`). */
const forgettable = async (deps: PurgeDeps, current: readonly Frame[]) => {
  const plan = forgetPlan(deps, current);
  await refuseForgetReachable(deps, plan);
  return {
    plan,
    stuck: new Set<CardId>(),
    left: [] as FrameId[],
    unreadable: [] as FrameId[],
    waiting: [] as FrameId[],
  };
};

/** The answer of `frames.purge`: the frames purged, and the lists of those left that are not empty. */
const purgedAnswer = (
  purged: readonly FrameId[],
  left: Readonly<Record<'unreachable' | 'unreadable' | 'unsettled', readonly FrameId[]>>,
): FramesPurged => ({
  purged: purged.length,
  ids: [...purged],
  ...Object.fromEntries(Object.entries(left).filter(([, ids]) => ids.length > 0)),
});

/**
 * Builds the loop of `frames.purge`: checks every frame first (unknown: `NOT_FOUND`; active: `INVALID_INPUT` with
 * `FramesPurgeRefused` details; a trashed frame a live job reads: `CONFLICT` `in-use`, while `all` leaves it in the trash; a frame
 * whose drive is not there: `CONFLICT` `unreachable`, one whose drive could not be read: `CONFLICT` `unreadable`, one whose earlier
 * move waits to be put back on a drive that is there: `CONFLICT` `unsettled`, while `all` leaves all three; every
 * path proven, one with no file there left out), then per frame: waits for its
 * preview encodes already running, deletes the sidecar and the PNG (an encode that starts now has no source and writes
 * nothing), waits again for those that began before, deletes the previews, and only then marks the row `purged`, so no WebP is left behind and a
 * failure leaves the frame in the trash to retry. A purged frame is skipped; each purge is journaled. One
 * `frame.updated` names the frames purged (also when a later frame fails); a tombstone left without trashed frames ends.

 * An active frame of the anonymous session is the exception: it has no trash, so `purge` deletes it straight
 * from its folder, its paths proven below the project's root, and journals nothing.

 * With `forget` (the way out for a drive gone for good) the named frames, live or trashed, end as purged rows and lose their
 * previews; their files stay where they are, so only frames whose drive is not there go: one whose drive could not be read is refused
 * `unreadable`, one that waits for its move to be put back `unsettled`, any other on a drive that is there `reachable`, and nothing is forgotten then.
 */
export const makePurge =
  (deps: PurgeDeps): PurgeFrames =>
  async (input) => {
    const { frames, bus } = deps;
    const purgeOne = makePurgeOne(deps);
    const { current, heirs } = scopeOf(deps, input);
    const session = new Set(current.filter((frame) => inSession(deps, frame)));
    const forget = 'forget' in input && input.forget === true;
    if (!forget) {
      refuseLive(current, session);
    }
    refuseTrashedInUse(inUseOf(deps), current);
    // a card whose version would not go (or lies on a drive that is not there) keeps its main: the retry finds the card whole
    const { plan, stuck, left, unreadable, waiting } = forget
      ? await forgettable(deps, current)
      : await reachablePart(deps, await purgePlan(deps, current, session), input);
    const purged: FrameId[] = [];
    const failures = keepFirstFailure();
    try {
      for (const { frame, targets } of plan) {
        if (isMainFrame(frame) && stuck.has(cardIdOf(frame))) {
          continue;
        }
        // a session main that goes alone hands its card on first; the row is read again, its marks have left it
        const heir = heirs.get(frame.id);
        const done = await failures.attempt(() =>
          handingOver(deps, { id: frame.id, heir }, () =>
            purgeOne(heir === undefined ? frame : (frames.findById(frame.id) ?? frame), targets),
          ),
        );
        if (!done) {
          stuck.add(cardIdOf(frame));
          continue;
        }
        purged.push(frame.id);
        if (!session.has(frame)) {
          journalPurge(deps, frame);
        }
      }
    } finally {
      await endTombstones(
        deps,
        plan.map(({ frame }) => frame.projectId),
      );
      if (purged.length > 0) {
        bus.publish({ type: 'frame.updated', data: { ids: purged } });
      }
    }
    failures.rethrow();
    return purgedAnswer(purged, { unreachable: left, unreadable, unsettled: waiting });
  };

/** What a project's deletion purges, what it keeps for the tombstone, and the paths whose folders it may remove. */
const deletionPlan = async (deps: PurgeDeps, project: Project) => {
  const { frames } = deps;
  const root = project.outputRoot.win;
  const anonymous = deps.workspaces.findById(project.workspaceId)?.kind === 'anonymous';
  const active = allFrames(frames, { projectId: project.id, status: 'active' });
  const trashed = allFrames(frames, { projectId: project.id, status: 'trashed' });
  // the anonymous session leaves nothing: its trash goes whole; elsewhere the trashed frames stay for the tombstone
  const kept = anonymous ? [] : trashed;
  const plan: { frame: Frame; targets: PurgeTargets }[] = [];
  const previewsOf = (frame: Frame): string[] =>
    anonymous ? sealedPreviews(deps, project, frame) : cachedPreviews(deps.thumbsDir, frame);
  for (const frame of active) {
    plan.push({ frame, targets: await belowRoot(deps, root, frame, previewsOf(frame)) });
  }
  for (const frame of anonymous ? trashed : []) {
    const targets = purgeTargets(deps.files, proveTrashed(deps, project), previewsOf(frame), frame);
    plan.push({ frame, targets: await targets });
  }
  // frames purged earlier (the trash was emptied) and the trashed ones (as they lay before this call) left their folders
  // behind: folder candidates only
  const purgedBefore = allFrames(frames, { projectId: project.id, status: 'purged' });
  const earlier = [
    ...[...purgedBefore, ...trashed].flatMap((frame) => [
      frame.files.sidecar.win,
      frame.files.image.win,
    ]),
    ...placesBefore(root, [...purgedBefore, ...kept]),
  ];
  return { plan, kept, earlier, active: active.length };
};

/**
 * The version that takes the card of a main going with its project: one alive in another project, where a move that failed midway
 * left it (the main moves last). Without it that version would stay active in a card with no main, with no tile to reach it by.
 */
const heirElsewhere = (
  frames: FrameRepository,
  main: Frame,
  project: Project,
): FrameId | undefined => {
  if (!isMainFrame(main) || main.versionCount === undefined) {
    return undefined;
  }
  const elsewhere = cardRowsOf(frames, main).filter((row) => row.projectId !== project.id);
  return heirOf(elsewhere, main, new Set())?.id;
};

/**
 * Builds the file part of `projects.delete`: every active frame of the project (a `purged` one
 * has no files) loses its sidecar, image and previews exactly as in a purge, with paths from the rows only, each proven
 * below the project's own root (`assertBelow`; a bad one is `INTERNAL` and nothing has been deleted yet, unless no file
 * lies there: then the frame goes in its row alone). Its trashed frames stay for the tombstone; in the anonymous session
 * they are purged too. Then each asset file below `<root>\.onart\refs` (one that an asset of another project also names
 * stays); then the folders left empty, deepest first, by a non-recursive «only if empty»: the refs folder and
 * every folder that held a removed or trashed file with its ancestors up to the root, never one that is or holds another
 * project's root; the root itself only when empty and named as the slug (a root can be the user's own folder). Files no
 * row names stay, and keep their folders. One `frame.updated` names the frames purged, also after a failure.

 * A main whose card still has a version alive in another project hands it the card first (`heirElsewhere`).

 * With `emptied` (a workspace delete's: the project's frames have been moved out) an active frame found in the plan
 * refuses `CONFLICT` `busy` before any file goes: a restore in place holds the frame lock only, so one may have come back
 * after the move, and it is not this deletion's to purge. A frame whose drive is not there refuses `CONFLICT` `unreachable` (`ids`)
 * the same way (`unreadable` for a drive that could not be read): its file would be read as gone and come back later with no row.
 * @throws {AppError} `CONFLICT` (`busy`) with `emptied` and an active frame; `CONFLICT` (`unreachable`, `unreadable`).
 */
export const makePurgeProject =
  (deps: PurgeDeps): PurgeProject =>
  async (project, { emptied = false } = {}) => {
    const { files, assets, bus } = deps;
    const purgeOne = makePurgeOne(deps);
    const { plan, kept, earlier, active } = await deletionPlan(deps, project);
    if (emptied && active > 0) {
      throw conflictRefusal(
        'busy',
        `"${project.name}" holds ${String(active)} active frame(s) again: nothing was deleted`,
      );
    }
    await refuseUnreachableDeletion(deps, plan);
    const refFiles = ownRefFiles(assets, project);
    const purged: FrameId[] = [];
    const removed: string[] = [];
    const failures = keepFirstFailure();
    try {
      // a file that will not go (another program holds it) stops nothing else: the retry finds only what is left
      for (const { frame, targets } of plan) {
        const heir = heirElsewhere(deps.frames, frame, project);
        // the row is read again once the card is handed over: the marks left it, and its snapshot still holds them
        const done = await failures.attempt(() =>
          handingOver(deps, { id: frame.id, heir }, () =>
            purgeOne(
              heir === undefined ? frame : (deps.frames.findById(frame.id) ?? frame),
              targets,
            ),
          ),
        );
        if (done) {
          purged.push(frame.id);
          removed.push(...targets.originals);
        }
      }
      for (const path of refFiles) {
        await failures.attempt(() => files.remove(path));
      }
      await clearProjectFolders(deps, project, [...removed, ...earlier, ...refFiles]);
    } finally {
      if (purged.length > 0) {
        bus.publish({ type: 'frame.updated', data: { ids: purged } });
      }
    }
    failures.rethrow();
    return { frames: purged.length, assets: refFiles.length, kept: kept.length };
  };
