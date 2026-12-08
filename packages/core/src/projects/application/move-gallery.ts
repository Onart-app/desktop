import { AppError, sameFolder } from '@onart/contracts';

import {
  isWithinFolder,
  joinPath,
  makeGalleryRebase,
  planGalleryMove,
  rewriteFor,
} from '../domain/gallery-paths.ts';
import { refusedFolder } from '../domain/output-root-policy.ts';
import { conflictRefusal, failureText, newRunSlot } from '../../system/index.ts';
import { clearAfterRestart, clearGallery, copiedOf } from './clear-copied.ts';
import { changedBetween, copyItemOf, ensureRoom } from './copy-items.ts';

import type { EventBus } from '../../events/index.ts';
import type { Ends, FolderDisk, MoveJournal } from '../../folders/index.ts';
import type { Clock, RunSlot } from '../../system/index.ts';
import type { FolderRefusal } from '../domain/output-root-policy.ts';
import type { GalleryPlan, GalleryRebase } from '../domain/gallery-paths.ts';
import type { CopyItem } from './copy-items.ts';
import type {
  GalleryEntry,
  GalleryFiles,
  GalleryQueue,
  GalleryRelocated,
  GalleryRelocation,
  GalleryStore,
} from './ports.ts';
import type { ProjectRepository } from './ports.ts';
import type {
  GalleryMoveInput,
  GalleryMoveStatus,
  GalleryRoom,
  GalleryRoomInput,
  Project,
} from '@onart/contracts';

/** The gallery move procedures of the API (`gallery.status | move | room`). */
export interface MoveGallery {
  /** Where the move stands: `idle` until one started after the studio did, then the last one's state. */
  status(): GalleryMoveStatus;
  /**
   * Runs a writer of paths or files of the gallery (a frame action, an asset import, a queue
   * resume) unless a move holds the gallery (from its claim to its end). A move that claims the
   * gallery waits for the writers already running.
   * @throws {AppError} `CONFLICT` (`moving`) while a move holds the gallery
   */
  guard<T>(work: () => T): T;
  /**
   * Starts the move and answers `moving` once the checks passed; the copy goes on in the background
   * and every change of state reaches the event stream.
   * @throws {AppError} `INVALID_INPUT` (a refused folder, a folder that holds a different file, no
   * project in the gallery), `CONFLICT` (`running`, `busy`, `low-disk`)
   */
  move(input: GalleryMoveInput): Promise<GalleryMoveStatus>;
  /**
   * What a move to `to` would weigh (the files of the projects in the gallery in force and its trash) and the free room on the
   * drive that holds `to`. A figure that cannot be told (a pair the move would refuse, a file it would not copy, a drive that
   * does not answer) is `null`. Changes nothing, and runs beside a move.
   */
  room(input: GalleryRoomInput): Promise<GalleryRoom>;
  /**
   * The start's end of a move the journal left: when no project's output root lies in `from` (the rows switched) the clear of the
   * old folder goes on, else nothing is deleted; then the journal's entry ends. A clear that fails throws and keeps the entry.
   * The gallery is held meanwhile as during a move: `guard` and `move` refuse until it ends.
   */
  resume(ends: Ends): Promise<void>;
  /** Studio shutdown: aborts a move, waits for its end and publishes nothing more. */
  stop(): Promise<void>;
}

/** What {@link makeMoveGallery} stands on. */
export interface MoveGalleryDeps {
  readonly projects: ProjectRepository;
  readonly files: GalleryFiles;
  readonly store: GalleryStore;
  /** What the clear of the old folder may delete (the folder moves' own port). */
  readonly disk: FolderDisk;
  /** The record of the move in flight (the folder moves' own port): `filling`, `switched`, ended after the clear. */
  readonly journal: MoveJournal;
  readonly queue: GalleryQueue;
  readonly bus: EventBus;
  /** Throttles the progress events. */
  readonly clock: Clock;
  /** The gallery folder in force (`paths.gallery`, else the studio's own), read at each move. */
  readonly gallery: () => string;
  /** Judges the new folder like an output root: why it is refused (the line and the typed reason), or undefined. */
  readonly judge: (folder: string) => FolderRefusal | undefined;
  /** Makes the new folder the default for new projects (`paths.gallery`) once the rows moved. */
  readonly saveGallery: (folder: string) => Promise<void>;
  /** Called with the error of a move that failed after it was accepted (logging). */
  readonly onFailure?: ((error: unknown) => void) | undefined;
  /** Whether a move of another folder (the models, the engine) runs: the gallery then refuses to start (one move at a time). */
  readonly otherMoveRuns?: (() => boolean) | undefined;
}

/** The least time between two progress events of a running copy. */
export const PROGRESS_GAP_MS = 300;

/** A run from its claim to its end. */
interface Run extends RunSlot {
  status: GalleryMoveStatus;
  published: number;
}

type Moving = Extract<GalleryMoveStatus, { state: 'moving' }>;

const messageOf = (error: unknown): string => failureText(error, 'the move failed');

/** What the rows' rewrite is told: the moved projects and the gallery's shared trash. */
const relocationOf = (
  plan: GalleryPlan,
  { from, to }: Pick<GalleryRelocation, 'from' | 'to'>,
): GalleryRelocation => ({
  from,
  to,
  projectIds: plan.moved.map((project) => project.id),
  trash: plan.trash,
});

const newRun = (status: GalleryMoveStatus): Run => ({ ...newRunSlot(), status, published: 0 });

/** The roots' files as the items to copy, each marked absent or already there; refuses a different file. */
const itemsOf = async (
  deps: MoveGalleryDeps,
  roots: readonly string[],
  rebase: GalleryRebase,
  signal: AbortSignal,
): Promise<{ items: CopyItem[]; scans: Map<string, GalleryEntry[]> }> => {
  const items: CopyItem[] = [];
  const scans = new Map<string, GalleryEntry[]>();
  for (const root of roots) {
    const entries = await deps.files.scan(root, signal);
    scans.set(root, entries);
    for (const entry of entries) {
      signal.throwIfAborted();
      const source = joinPath(root, entry.path);
      const target = rebase(source) ?? source;
      items.push(
        await copyItemOf(deps.files, entry, { source, target }, rewriteFor(entry.path, rebase)),
      );
    }
  }
  return { items, scans };
};

/** The checked plan of one accepted move: what to copy, how paths map, and the first progress. */
interface Prepared {
  readonly rebase: GalleryRebase;
  readonly items: readonly CopyItem[];
  readonly scans: ReadonlyMap<string, GalleryEntry[]>;
  readonly bytes: number;
}

/** The projects in the trash that can come back and lie in `from`: they move too, or `projects.undelete` would bring them back to the old folder. */
const softTombstonesIn = (projects: ProjectRepository, from: string): Project[] =>
  projects
    .listTombstones()
    .flatMap(({ project }) => projects.findSoftTombstone(project.id) ?? [])
    .filter((project) => isWithinFolder(project.outputRoot.win, from));

/** The status from the claim to the end of the checks: nothing is counted yet. */
const checkingStatus = (from: string, to: string): Moving => ({
  state: 'moving',
  from,
  to,
  phase: 'checking',
  files: 0,
  filesDone: 0,
  bytes: 0,
  bytesDone: 0,
});

/** The bytes a move from `from` to `to` would copy, or null when the pair is refused or a file would not be copied. */
const weightOf = async (
  deps: MoveGalleryDeps,
  from: string,
  to: string,
): Promise<number | null> => {
  try {
    const projects = [...deps.projects.list(), ...softTombstonesIn(deps.projects, from)];
    let bytes = 0;
    for (const root of planGalleryMove(projects, from, to).roots) {
      for (const entry of await deps.files.scan(root)) {
        bytes += entry.size;
      }
    }
    return bytes;
  } catch {
    // an estimate only: the move itself judges the pair and the files, and the ask falls back to the count of projects
    return null;
  }
};

/** Free bytes on the drive that holds `folder`, or null when the drive does not answer. */
const freeOf = async (deps: MoveGalleryDeps, folder: string): Promise<number | null> =>
  (await deps.files.freeBytes(folder)) ?? null; // the ask then shows no free room

/** The first progress of an accepted move. */
const firstStatus = (prepared: Prepared, from: string, to: string): Moving => ({
  state: 'moving',
  from,
  to,
  phase: 'copying',
  files: prepared.items.length,
  filesDone: 0,
  bytes: prepared.bytes,
  bytesDone: 0,
});

/** One accepted move as `execute` runs it. */
interface Job {
  readonly run: Run;
  readonly relocation: GalleryRelocation;
  readonly prepared: Prepared;
  readonly first: Moving;
  /** How many of the moved projects are in the trash: the count the user reads leaves them out. */
  readonly inTrash: number;
}

/** Publishes a state of a run; nothing goes out once the studio stops it. */
const publish = (deps: MoveGalleryDeps, run: Run, status: GalleryMoveStatus): void => {
  run.status = status;
  run.published = deps.clock.now().getTime();
  if (!run.controller.signal.aborted) {
    deps.bus.publish({ type: 'gallery.move', data: status });
  }
};

/** Progress inside the copy: at most one event per gap. */
const progress = (deps: MoveGalleryDeps, run: Run, status: Moving): void => {
  run.status = status;
  if (deps.clock.now().getTime() - run.published >= PROGRESS_GAP_MS) {
    publish(deps, run, status);
  }
};

/** The checks before any byte is copied; throws what the caller answers. */
const prepare = async (
  deps: MoveGalleryDeps,
  run: Run,
  { from, to }: Pick<GalleryRelocation, 'from' | 'to'>,
  roots: readonly string[],
): Promise<Prepared> => {
  const rebase = makeGalleryRebase(from, to);
  const { items, scans } = await itemsOf(deps, roots, rebase, run.controller.signal);
  const need = items.reduce((sum, item) => sum + (item.absent ? item.entry.size : 0), 0);
  await ensureRoom(deps.files, { to, need, what: 'the gallery' });
  const bytes = items.reduce((sum, item) => sum + item.entry.size, 0);
  return { rebase, items, scans, bytes };
};

const copyAll = async (
  deps: MoveGalleryDeps,
  { run, prepared, first }: Job,
  tally: { copied: number },
): Promise<void> => {
  let state = first;
  for (const item of prepared.items) {
    const result = await deps.files.copy(item.source, item.target, {
      rewrite: rewriteFor(item.entry.path, prepared.rebase),
      signal: run.controller.signal,
    });
    tally.copied += result === 'copied' ? 1 : 0;
    state = {
      ...state,
      filesDone: state.filesDone + 1,
      bytesDone: state.bytesDone + item.entry.size,
    };
    progress(deps, run, state);
  }
};

/** The old gallery must be what it was when the copy began, or the copy may miss a change. */
const ensureUnchanged = async (
  deps: MoveGalleryDeps,
  scans: ReadonlyMap<string, GalleryEntry[]>,
  signal: AbortSignal,
): Promise<void> => {
  for (const [root, before] of scans) {
    const changed = changedBetween(before, await deps.files.scan(root, signal));
    if (changed !== undefined) {
      throw conflictRefusal(
        'changed',
        `The gallery changed while it was copied (${joinPath(root, changed)}); nothing was moved: try again`,
      );
    }
  }
};

/** Writes a word of the journal; a journal that cannot be written is logged, for the move itself is not undone by it. */
const noted = async (
  deps: MoveGalleryDeps,
  entry: Parameters<MoveJournal['write']>[0],
): Promise<void> => {
  try {
    await deps.journal.write(entry);
  } catch (error) {
    deps.onFailure?.(error);
  }
};

/** The copy, the check and the switch of the rows: what a failure of leaves every source file and every row as it was. */
const fillAndSwitch = async (
  deps: MoveGalleryDeps,
  job: Job,
  tally: { copied: number },
): Promise<GalleryRelocated> => {
  const { run, relocation, prepared, first } = job;
  await deps.files.makeTarget?.(relocation.to);
  await copyAll(deps, job, tally);
  publish(deps, run, {
    ...first,
    phase: 'switching',
    filesDone: first.files,
    bytesDone: first.bytes,
  });
  await ensureUnchanged(deps, prepared.scans, run.controller.signal);
  return deps.store.relocate(relocation);
};

/** Saves the folder as the default for new projects; true when it could not be saved (logged). */
const defaultNotSaved = (deps: MoveGalleryDeps, to: string): Promise<boolean> =>
  deps.saveGallery(to).then(
    () => false,
    (error: unknown) => {
      deps.onFailure?.(error);
      return true;
    },
  );

/**
 * The background half: copy, check, switch the rows, save the folder, then clear the old folder. Never throws. The clear starts
 * only once the rows' transaction committed; a failure before it deletes nothing.
 */
const execute = async (deps: MoveGalleryDeps, job: Job): Promise<GalleryMoveStatus> => {
  const { run, relocation, prepared, first, inTrash } = job;
  const { from, to } = relocation;
  const tally = { copied: 0 };
  let moved: GalleryRelocated;
  try {
    moved = await fillAndSwitch(deps, job, tally);
  } catch (error) {
    if (!run.controller.signal.aborted) {
      deps.onFailure?.(error);
    }
    try {
      await deps.journal.clear();
    } catch (clearError) {
      deps.onFailure?.(clearError);
    }
    const cause =
      error instanceof AppError && error.details?.reason === 'changed' ? 'changed' : 'copy';
    return { state: 'failed', from, to, reason: messageOf(error), cause, copied: tally.copied };
  }
  // only a move of the gallery itself makes the target the default for new projects
  const notSaved = sameFolder(from, deps.gallery()) ? await defaultNotSaved(deps, to) : false;
  await noted(deps, { kind: 'gallery', from, to, phase: 'switched' });
  publish(deps, run, {
    ...first,
    phase: 'clearing',
    filesDone: first.files,
    bytesDone: first.bytes,
  });
  const copied = copiedOf(prepared);
  const stayed = await clearGallery(deps, { from, to }, copied, run.controller.signal).catch(
    (error: unknown) => {
      // the journal stays, so the next start tries again; what is left is counted as stayed
      if (!run.controller.signal.aborted) {
        deps.onFailure?.(error);
      }
      return first.files;
    },
  );
  return {
    state: 'done',
    from,
    to,
    projects: moved.projects - inTrash,
    files: first.files,
    bytes: first.bytes,
    stayed,
    ...(notSaved ? { defaultNotSaved: true as const } : {}),
  };
};

/** Ends the journal's gallery entry at the start; see {@link MoveGallery.resume}. */
const resumeEntry = async (
  deps: MoveGalleryDeps,
  ends: Ends,
  writers: ReadonlySet<Promise<unknown>>,
): Promise<void> => {
  // a writer accepted before the hold ends first, as before a move's scan
  await Promise.allSettled([...writers]);
  const { from, to } = ends;
  const trashed = [from, to].flatMap((folder) => softTombstonesIn(deps.projects, folder));
  await clearAfterRestart(deps, ends, [...deps.projects.list(), ...trashed]);
};

/**
 * Runs `work` unless a move holds the gallery (`held`); a promise it returns is kept in `writers` until it settles, so a move
 * that claims the gallery waits for it.
 */
const guarded = <T>(held: boolean, writers: Set<Promise<unknown>>, work: () => T): T => {
  if (held) {
    throw conflictRefusal('moving', 'The gallery is being moved: try again when the move ends');
  }
  const result = work();
  if (result instanceof Promise) {
    const tracked: Promise<unknown> = result.finally(() => writers.delete(tracked));
    tracked.catch(() => undefined);
    writers.add(tracked);
  }
  return result;
};

/**
 * The gallery move: a job that pauses the queue,
 * checks the space on the target, copies file by file (each checked by size and sha256), checks
 * that the old gallery did not change meanwhile, rewrites the output roots, frames and assets in
 * ONE transaction and resumes the queue. The unit is the gallery folder: every project whose
 * output root lies in it moves to the same place under the new folder; projects elsewhere stay.
 * Once the rows switched and the default folder was saved, the old folder is cleared: each file whose copy is proven the same
 * (size and sha256) and that no row names goes, then the empty folders; what is left is counted in `stayed`. A move that fails
 * changes no row and touches no file of the old folder; the files it copied stay in the target and are reported (`copied`), and a
 * retry finds them there and skips them. The journal says `filling` before the first copy and `switched` after the rows' commit,
 * and ends with the clear, so a restart goes on with it. One move at a time; a job running or waiting refuses the start, and the
 * queue is held until the clear ends.
 */
export const makeMoveGallery = (deps: MoveGalleryDeps): MoveGallery => {
  let idle: GalleryMoveStatus = { state: 'idle' };
  let active: Run | undefined;
  // a restart's clear of the old folder: the gallery is held as during the move it ends
  let resuming = false;
  let stopped = false;
  const writers = new Set<Promise<unknown>>();

  /** Frees the queue and the slot; `final` is what the next `status()` reads (a refused start keeps the last one). */
  const end = (run: Run, release: () => void, final?: GalleryMoveStatus): void => {
    release();
    idle = final ?? idle;
    active = undefined;
    run.release();
  };

  const move = async (input: GalleryMoveInput): Promise<GalleryMoveStatus> => {
    // Everything up to the claim is synchronous: two calls at once give one `running`.
    if (active !== undefined || resuming || stopped || deps.otherMoveRuns?.() === true) {
      throw conflictRefusal('running', 'A gallery move is running already');
    }
    const { to } = input;
    const from = input.from ?? deps.gallery();
    const refusal = deps.judge(to);
    if (refusal !== undefined) {
      throw refusedFolder(refusal, 'to');
    }
    const inTrash = softTombstonesIn(deps.projects, from);
    const plan = planGalleryMove([...deps.projects.list(), ...inTrash], from, to);
    const busy = deps.queue.busy();
    if (busy !== undefined) {
      throw conflictRefusal('busy', busy);
    }
    const previous = idle;
    const run = newRun(previous);
    active = run;
    const release = deps.queue.pause();
    try {
      // every guarded writer is refused from here on: say so at once, not after the files are read
      publish(deps, run, checkingStatus(from, to));
      await Promise.allSettled([...writers]);
      const prepared = await prepare(deps, run, { from, to }, plan.roots);
      const first = firstStatus(prepared, from, to);
      await deps.journal.write({ kind: 'gallery', from, to, phase: 'filling' });
      publish(deps, run, first);
      const relocation = relocationOf(plan, { from, to });
      void execute(deps, { run, relocation, prepared, first, inTrash: inTrash.length }).then(
        (final) => {
          if (!run.controller.signal.aborted) {
            publish(deps, run, final);
          }
          end(run, release, final);
        },
      );
      return first;
    } catch (error) {
      publish(deps, run, previous);
      end(run, release);
      throw error;
    }
  };

  return {
    status: () => active?.status ?? idle,
    guard: <T>(work: () => T): T => guarded(active !== undefined || resuming, writers, work),
    move,
    resume: (ends) => {
      resuming = true;
      return resumeEntry(deps, ends, writers).finally(() => {
        resuming = false;
      });
    },
    room: async ({ to }) => {
      const [bytes, free] = await Promise.all([
        weightOf(deps, deps.gallery(), to),
        freeOf(deps, to),
      ]);
      return { bytes, free };
    },
    stop: async () => {
      stopped = true;
      const run = active;
      run?.controller.abort();
      await run?.done;
    },
  };
};
