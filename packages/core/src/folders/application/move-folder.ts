import { AppError, sameFolder } from '@onart/contracts';

import { PROGRESS_GAP_MS } from '../../projects/index.ts';
import { conflictRefusal, failureText, newRunSlot } from '../../system/index.ts';
import { clearMoved, ensureUnchanged, ofGallery } from './folder-files.ts';
import {
  claim,
  holdAll,
  holdsNothing,
  inForceOf,
  legsOf,
  prepare,
  refusalOfRoot,
  refuseShared,
  switchAll,
  weightOf,
} from './folder-legs.ts';

import type { EventBus } from '../../events/index.ts';
import type { CopyItem, GalleryFiles, MoveGallery } from '../../projects/index.ts';
import type { Clock, RunSlot } from '../../system/index.ts';
import type {
  FolderKindRow,
  FolderRootRow,
  Leg,
  MovedKind,
  Moving,
  OwnKind,
  Plan,
} from './folder-legs.ts';
import type { Ends, FolderDisk, FolderFit, MoveJournal } from './ports.ts';
import type {
  FolderMoveInput,
  FolderMoveKind,
  FolderMoveStatus,
  FolderRoom,
  FolderRoomInput,
} from '@onart/contracts';

export type { FolderKindRow, FolderRootRow, OwnKind };

/** What {@link makeMoveFolder} stands on. */
export interface MoveFolderDeps {
  /** The gallery's own move, the first row of the table: this use case starts it and answers through it. */
  readonly gallery: MoveGallery;
  /** The kinds besides the gallery. */
  readonly rows: Readonly<Record<OwnKind, FolderKindRow>>;
  /** The Onart folder over the models and the engine rows; absent where no studio keeps them together. */
  readonly root?: FolderRootRow | undefined;
  readonly files: GalleryFiles;
  /** Judges the Onart folder a window asks about beyond the rows' rules: a folder nothing can be written in, a path too long; absent: none. */
  readonly fit?: FolderFit | undefined;
  readonly disk: FolderDisk;
  readonly journal: MoveJournal;
  readonly bus: EventBus;
  /** Throttles the progress events. */
  readonly clock: Clock;
  /** Called with the error of a move that failed after it was accepted, and of a clear that did not end (logging). */
  readonly onFailure?: ((error: unknown) => void) | undefined;
}

/** The folder moves of the API (`folders.status | move | cancel | room`). */
export interface MoveFolder {
  /** Where the move stands: the running or last one of the models or engine, else the gallery's, else `idle`. */
  status(): FolderMoveStatus;
  /** Whether a move of the models or engine folder runs (the gallery's own move refuses to start beside it). */
  running(): boolean;
  /**
   * Starts the move of `kind` and answers `moving` once the checks passed; the rest goes on in the background and every change of
   * state reaches the event stream. The gallery's goes through {@link MoveGallery.move}.
   * @throws {AppError} `INVALID_INPUT` (a refused folder, no folder in force, a folder that holds a different file), `CONFLICT`
   * (`running`, `busy`, `low-disk`, `shared`: another copy of Onart uses the folder, `nothing-to-move`: the folder holds nothing of
   * ours, the caller uses the new one at once), `CANCELLED` (stopped by {@link MoveFolder.cancel} before it was accepted)
   */
  move(input: FolderMoveInput): Promise<FolderMoveStatus>;
  /**
   * Runs `work`, a writer into the folder of `kind`, unless a move of that kind runs.
   * @throws {AppError} `CONFLICT` (`moving`) while a move holds the folder
   */
  guard<T>(kind: OwnKind, work: () => T): T;
  /** Stops the running move until it switches the folder in force; one past that is left to end. Answers where it stands. */
  cancel(): FolderMoveStatus;
  /** What a move to `to` would weigh and the free room on its drive; a figure that cannot be told is `null`. */
  room(input: FolderRoomInput): Promise<FolderRoom>;
  /** The start: ends what a move left in the journal (before the switch the old folder stays, after it the clear goes on). */
  resume(): Promise<void>;
  /** Studio shutdown: aborts a move, waits for its end and publishes nothing more. */
  stop(): Promise<void>;
}

/** A run from its claim to its end. */
interface Run extends RunSlot {
  kind: MovedKind;
  /** The rows the run holds: the folder's own, or both of the Onart folder. */
  kinds: readonly OwnKind[];
  status: FolderMoveStatus;
  published: number;
  /** The switch of the folder in force began: a cancel is too late. */
  switched: boolean;
  /** Files this run put into the target. */
  copied: number;
}

/** What the factory keeps between calls, which the steps read through one handle. */
interface Machine {
  readonly deps: MoveFolderDeps;
  idle: FolderMoveStatus;
  active: Run | undefined;
  stopped: boolean;
  resuming: Promise<void>;
  /** The start's resume of a journal runs (its clear is the tail of a move): no new move starts beside it. */
  resumeRuns: boolean;
}

/** Whether a move of the models or engine folder, or the resumed tail of one, runs now. */
const ownRuns = (machine: Machine): boolean => machine.active !== undefined || machine.resumeRuns;

const movingStatus = (kind: FolderMoveKind, ends: Ends, rest: Partial<Moving> = {}): Moving => ({
  state: 'moving',
  kind,
  ...ends,
  phase: 'checking',
  files: 0,
  filesDone: 0,
  bytes: 0,
  bytesDone: 0,
  cancellable: true,
  ...rest,
});

/** Whether the studio is shutting down: read through a function, so a check made before an await is not taken as still true. */
const isStopped = (machine: Machine): boolean => machine.stopped;

/** Runs a step whose failure is only logged. */
const logged = async (machine: Machine, step: Promise<unknown>): Promise<void> => {
  try {
    await step;
  } catch (error) {
    machine.deps.onFailure?.(error);
  }
};

const publish = (machine: Machine, run: Run, status: FolderMoveStatus): void => {
  run.status = status;
  run.published = machine.deps.clock.now().getTime();
  if (!machine.stopped) {
    machine.deps.bus.publish({ type: 'folders.move', data: status });
  }
};

const progress = (machine: Machine, run: Run, status: Moving): void => {
  run.status = status;
  if (machine.deps.clock.now().getTime() - run.published >= PROGRESS_GAP_MS) {
    publish(machine, run, status);
  }
};

/**
 * The clear after the switch: its failure is logged and leaves the journal, so the next start goes on with it. The files copied go
 * first (each only when its copy matches), the engine's own list last: its record is the last to go, so a stop in between leaves a list.
 */
const clearOld = async (
  machine: Machine,
  legs: readonly Leg[],
  unknown: number,
): Promise<number> => {
  try {
    let stayed = 0;
    for (const leg of legs) {
      stayed += await clearMoved(machine.deps, leg.row.engine, leg.ends);
    }
    await machine.deps.journal.clear();
    return stayed;
  } catch (error) {
    machine.deps.onFailure?.(error);
    return unknown;
  }
};

/** Copies the items in order, each progress adding to `state`; answers the state at the end. */
const copyAll = async (
  machine: Machine,
  run: Run,
  items: readonly CopyItem[],
  first: Moving,
): Promise<Moving> => {
  let state = first;
  for (const item of items) {
    const result = await machine.deps.files.copy(item.source, item.target, {
      signal: run.controller.signal,
    });
    run.copied += result === 'copied' ? 1 : 0;
    state = {
      ...state,
      filesDone: state.filesDone + 1,
      bytesDone: state.bytesDone + item.entry.size,
    };
    progress(machine, run, state);
  }
  return state;
};

/** The fill: each leg in order (an engine rebuilt at the target, the files copied), and the old folders checked unchanged. */
const fill = async (machine: Machine, run: Run, plan: Plan): Promise<void> => {
  const { first } = plan;
  const { signal } = run.controller;
  let state = first;
  for (const step of plan.steps) {
    if (step.rebuild) {
      await step.leg.row.engine?.rebuild(step.leg.ends.to, signal);
    }
    if (step.leg.row.engine === undefined) {
      // a folder of files (the models): made, and marked, before the first copy; the engine's root is marked by its own install
      await machine.deps.files.makeTarget?.(step.leg.ends.to);
    }
    state = await copyAll(
      machine,
      run,
      step.parts.flatMap((part) => part.items),
      state,
    );
  }
  signal.throwIfAborted();
  run.switched = true;
  publish(machine, run, {
    ...first,
    phase: 'switching',
    filesDone: first.files,
    bytesDone: first.bytes,
    cancellable: false,
  });
  await ensureUnchanged(
    machine.deps.files,
    plan.steps.flatMap((step) => step.parts),
    signal,
  );
};

/** Why a run failed: it was stopped, the old folder changed under the copy, or the copy broke. */
const causeOf = (run: Run, error: unknown): 'cancelled' | 'changed' | 'copy' => {
  if (run.controller.signal.aborted || (error instanceof AppError && error.code === 'CANCELLED')) {
    return 'cancelled';
  }
  return error instanceof AppError && error.details?.reason === 'changed' ? 'changed' : 'copy';
};

/** The background half: fill, switch, clear. Never throws; the folder in force switched only on the way to `done`. */
const execute = async (machine: Machine, run: Run, plan: Plan): Promise<FolderMoveStatus> => {
  const { first } = plan;
  const ends = { from: first.from, to: first.to };
  const legs = plan.steps.map((step) => step.leg);
  try {
    await fill(machine, run, plan);
    await switchAll(machine.deps, legs);
  } catch (error) {
    run.switched = false;
    if (!run.controller.signal.aborted) {
      machine.deps.onFailure?.(error);
    }
    await logged(machine, machine.deps.journal.clear());
    return {
      state: 'failed',
      kind: first.kind,
      ...ends,
      reason: failureText(error, 'the move failed'),
      cause: causeOf(run, error),
      copied: run.copied,
      stayed: plan.first.files,
    };
  }
  await logged(
    machine,
    machine.deps.journal.write({ kind: first.kind, ...ends, phase: 'switched' }),
  );
  publish(machine, run, {
    ...first,
    phase: 'clearing',
    filesDone: first.files,
    bytesDone: first.bytes,
    cancellable: false,
  });
  const stayed = await clearOld(machine, legs, first.files);
  return {
    state: 'done',
    kind: first.kind,
    ...ends,
    files: first.files,
    bytes: first.bytes,
    stayed,
  };
};

/** Starts the move of the models folder, the engine folder or the Onart folder (both); see {@link MoveFolder.move}. */
const moveOwn = async (
  machine: Machine,
  kind: MovedKind,
  input: FolderMoveInput,
): Promise<FolderMoveStatus> => {
  // Everything up to the claim is synchronous: two calls at once give one `running`.
  if (ownRuns(machine) || machine.stopped || machine.deps.gallery.status().state === 'moving') {
    throw conflictRefusal('running', 'A folder move is running already');
  }
  const { legs, ends } = claim(machine.deps, kind, input);
  const previous = machine.idle;
  const run: Run = {
    ...newRunSlot(),
    kind,
    kinds: legs.map((leg) => leg.kind),
    status: previous,
    published: 0,
    switched: false,
    copied: 0,
  };
  machine.active = run;
  let release: (() => void) | undefined;
  const end = (final?: FolderMoveStatus): void => {
    release?.();
    machine.idle = final ?? machine.idle;
    machine.active = undefined;
    run.release();
  };
  // judged before anything is published or held: a refusal leaves no trace, the caller switches the folder at once
  try {
    await refuseShared(legs);
    if (await holdsNothing(machine.deps.files, legs, run.controller.signal)) {
      throw conflictRefusal('nothing-to-move', `The ${kind} folder holds nothing of ours to move`);
    }
  } catch (error) {
    end();
    throw error;
  }
  try {
    const start = movingStatus(kind, ends);
    publish(machine, run, start);
    release = await holdAll(legs);
    await machine.deps.journal.write({ kind, ...ends, phase: 'filling' });
    const plan = await prepare(machine.deps.files, run.controller.signal, legs, start);
    publish(machine, run, plan.first);
    void execute(machine, run, plan).then((final) => {
      publish(machine, run, final);
      end(final);
    });
    return plan.first;
  } catch (error) {
    await logged(machine, machine.deps.journal.clear());
    publish(machine, run, previous);
    end();
    throw run.controller.signal.aborted && !isStopped(machine)
      ? new AppError('CANCELLED', 'The folder move was cancelled', { cause: error })
      : error;
  }
};

/** Ends what the journal left: the folder in force decides, not the phase (a stop between the switch and the journal's word leaves `filling`). */
const resumeJournal = async (machine: Machine): Promise<void> => {
  const entry = await machine.deps.journal.read();
  if (entry === undefined) {
    return;
  }
  if (entry.kind === 'gallery') {
    // the gallery's own clear: it deletes only when no project's root still lies in the old folder, then the entry ends
    await machine.deps.gallery.resume(entry);
    return;
  }
  const inForce = inForceOf(machine.deps, entry.kind);
  const legs = legsOf(machine.deps, entry.kind, entry);
  if (inForce !== undefined && legs !== undefined && sameFolder(inForce, entry.to)) {
    await clearOld(machine, legs, 0);
  } else {
    await machine.deps.journal.clear();
  }
};

/**
 * The move of the gallery, the models folder or the engine folder as one use case over a table of kinds (the gallery's row is
 * {@link MoveGallery}). A move holds what uses the folder, fills the target (copy and sha256 check; the engine is rebuilt at the
 * target), switches the folder in force live and clears the old one: each old file whose copy matched is deleted, never another.
 * The journal says which folder moves where before the first copy; the old folder stays in force until the switch, so a stop before
 * it leaves the partial copy for a retry and a stop after it leaves the clear for the next start. One move at a time across kinds.
 */
export const makeMoveFolder = (deps: MoveFolderDeps): MoveFolder => {
  const machine: Machine = {
    deps,
    idle: { state: 'idle' },
    active: undefined,
    stopped: false,
    resuming: Promise.resolve(),
    resumeRuns: false,
  };
  return {
    status: () => {
      const own = machine.active?.status ?? machine.idle;
      return own.state === 'idle' ? ofGallery(deps.gallery.status()) : own;
    },
    running: () => ownRuns(machine),
    move: async (input) => {
      if (input.kind !== 'gallery') {
        return moveOwn(machine, input.kind, input);
      }
      if (ownRuns(machine)) {
        throw conflictRefusal('running', 'A folder move is running already');
      }
      const { from, to } = input;
      return ofGallery(await deps.gallery.move(from === undefined ? { to } : { from, to }));
    },
    guard: (kind, work) => {
      if (machine.active?.kinds.includes(kind) === true) {
        throw conflictRefusal('moving', `The ${kind} folder is being moved: try again later`);
      }
      return work();
    },
    cancel: () => {
      if (machine.active !== undefined && !machine.active.switched) {
        machine.active.controller.abort();
      }
      return machine.active?.status ?? machine.idle;
    },
    room: async ({ kind, to }) => {
      if (kind === 'gallery') {
        return deps.gallery.room({ to });
      }
      const [bytes, free, refusal] = await Promise.all([
        weightOf(deps, kind),
        deps.files.freeBytes(to),
        kind === 'root' ? refusalOfRoot(deps, to) : undefined,
      ]);
      return { bytes, free: free ?? null, ...(refusal === undefined ? {} : { refusal }) };
    },
    resume: () => {
      machine.resumeRuns = true;
      machine.resuming = resumeJournal(machine)
        .catch((error: unknown) => {
          deps.onFailure?.(error);
        })
        .finally(() => {
          machine.resumeRuns = false;
        });
      return machine.resuming;
    },
    stop: async () => {
      machine.stopped = true;
      const run = machine.active;
      run?.controller.abort();
      await run?.done;
      await machine.resuming;
    },
  };
};
