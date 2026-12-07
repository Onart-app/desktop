import {
  AppError,
  installFailureKindOf,
  installWayOf,
  LLAMA_UPDATE_STEP_IDS,
} from '@onart/contracts';

import { grownBytes } from '../../environment/index.ts';
import { conflictRefusal, failureText, newRunSlot } from '../../system/index.ts';
import { llamaEngineOf } from '../domain/engine-archs.ts';

import type {
  InstallBytes,
  InstallFailure,
  InstallFailureKind,
  LlamaEngine,
} from '@onart/contracts';
import type { Clock, RunSlot } from '../../system/index.ts';

/** What llama.cpp's folder holds and the app ships, read at each status. */
export interface LlamaDisk {
  /** `llama-server.exe` is there. */
  readonly present: boolean;
  /** The build it prints; absent while it is not read (a folder the studio cannot judge is never updated). */
  readonly build?: number | undefined;
  /** The build the app ships; absent when the app ships none. */
  readonly pinned?: number | undefined;
}

/** One step of a run as it is reported. */
export interface LlamaRunStep {
  readonly step: string;
  readonly index: number;
  readonly total: number;
  readonly note?: string | undefined;
  /** The bytes of the download so far, set while it runs. */
  readonly bytes?: InstallBytes | undefined;
}

/** What {@link makeManageLlamaEngine} stands on. */
export interface LlamaEnginePorts {
  readonly clock: Clock;
  /** The folder and the pin, read afresh. */
  readonly read: () => Promise<LlamaDisk>;
  /**
   * Fetches the pinned build, checks it and puts it in use (the switch is a turn of the GPU lane, with the helper stopped); throws
   * the failure with its typed `details.why`, `CANCELLED` when `signal` aborts. A failure leaves the folder in use as it was.
   */
  readonly run: (run: {
    readonly signal: AbortSignal;
    readonly onStep: (step: LlamaRunStep) => void;
  }) => Promise<void>;
  /** Why nothing may start now (the queue has work, ComfyUI installs), or undefined. */
  readonly busy: () => string | undefined;
  /** Tells the clients the state changed (`environment.status` with `llama`). */
  readonly publish: (status: LlamaEngine) => void;
  /** Hears the error of a run that failed after it was accepted (logging). */
  readonly onFailure?: ((error: unknown) => void) | undefined;
}

/** llama.cpp's download and update: one run at a time, in the states of ComfyUI's install. */
export interface ManageLlamaEngine {
  /** Where llama-server stands: the run going, else the last failure, else the folder. */
  status(): Promise<LlamaEngine>;
  /**
   * Starts the download (`install`: none is there) or the update (`sync`: the build in use is older than the pinned one) and answers
   * `updating` once it is accepted; the steps go on in the background and every change reaches `publish`. `sync` with nothing to do
   * answers the status.
   * @throws {AppError} `CONFLICT` (a run is going, the queue has work or ComfyUI installs, `install` with a server there, `sync` with
   * none or with a folder the studio did not read, the app ships no build)
   */
  start(kind: 'install' | 'sync'): Promise<LlamaEngine>;
  /** Aborts a run, waits for its end and answers the status; idle: just the status. */
  cancel(): Promise<LlamaEngine>;
  /** Whether a run is going. */
  running(): boolean;
  /** Studio shutdown: aborts a run and waits for its end, publishing nothing more. */
  stop(): Promise<void>;
}

/** The last failed run: what the status reads until the next attempt. */
type Failed = Extract<LlamaEngine, { state: 'failed' }>;

/** A run from its claim to its end. */
interface Run extends RunSlot {
  progress: Extract<LlamaEngine, { state: 'updating' }>;
  published: { step: string; at: number } | undefined;
}

/** How soon after the last news a note of the same step is told again. */
const NOTE_EVERY_MS = 400;

/** The kinds whose usual way out is another folder for the engine: llama.cpp has none to pick (its folder is the app's), so it is tried again. */
const FOLDER_KINDS: ReadonlySet<InstallFailureKind> = new Set(['blocked', 'foreign-folder']);

const asFailure = (error: unknown): InstallFailure => {
  const kind: InstallFailureKind =
    (error instanceof AppError ? installFailureKindOf(error.details) : undefined) ?? 'other';
  return { kind, way: FOLDER_KINDS.has(kind) ? 'retry' : installWayOf(kind) };
};

/** What the procedures share: the run going, the last failure, whether a start is being judged, and whether the studio is stopping. */
interface Shared {
  active: Run | undefined;
  failure: Omit<Failed, 'state' | 'build' | 'retry'> | undefined;
  stopped: boolean;
  claiming: boolean;
}

/** The state: the folder as it stands, or the last failure with the call that retries it. */
const settledOf = async (ports: LlamaEnginePorts, shared: Shared): Promise<LlamaEngine> => {
  const disk = await ports.read();
  if (shared.failure === undefined) {
    return llamaEngineOf(disk.present, disk.build, disk.pinned);
  }
  return {
    state: 'failed',
    ...shared.failure,
    ...(disk.build === undefined ? {} : { build: disk.build }),
    retry: disk.present ? 'sync' : 'install',
  };
};

/** Tells the clients the run's progress: each new step at once, the notes of one step not faster than {@link NOTE_EVERY_MS}. */
const told = (ports: LlamaEnginePorts, run: Run): void => {
  const now = ports.clock.now().getTime();
  const last = run.published;
  if (last?.step !== run.progress.step || now - last.at >= NOTE_EVERY_MS) {
    run.published = { step: run.progress.step, at: now };
    ports.publish(run.progress);
  }
};

/** Ends a run: the slot is free, `done` resolves. */
const endRun = (shared: Shared, run: Run): void => {
  if (shared.active === run) {
    shared.active = undefined;
  }
  run.release();
};

/** After the run: a failure is kept (a cancel is none), the end state is told. */
const finishRun = async (
  ports: LlamaEnginePorts,
  shared: Shared,
  run: Run,
  error: unknown,
): Promise<void> => {
  if (shared.stopped) {
    endRun(shared, run);
    return;
  }
  const cancelled =
    run.controller.signal.aborted || (error instanceof AppError && error.code === 'CANCELLED');
  if (error !== undefined && !cancelled) {
    ports.onFailure?.(error);
    shared.failure = {
      reason: failureText(error, 'the llama.cpp update failed'),
      step: run.progress.step,
      failure: asFailure(error),
    };
  }
  const final = await settledOf(ports, shared);
  endRun(shared, run);
  ports.publish(final);
};

/** Claims the slot and starts the run in the background; answers its first progress. */
const launchRun = (
  ports: LlamaEnginePorts,
  shared: Shared,
  to: number,
  from: number | undefined,
): LlamaEngine => {
  const run: Run = {
    ...newRunSlot(),
    progress: {
      state: 'updating',
      step: LLAMA_UPDATE_STEP_IDS[0],
      index: 0,
      total: LLAMA_UPDATE_STEP_IDS.length,
      ...(from === undefined ? {} : { from }),
      to,
    },
    published: undefined,
  };
  shared.active = run;
  shared.failure = undefined;
  ports.publish(run.progress);
  const onStep = (step: LlamaRunStep): void => {
    // the bytes stand on the later steps too (the update's whole download), and only grow
    const bytes = grownBytes(run.progress.bytes, step.bytes);
    run.progress = {
      state: 'updating',
      step: step.step,
      index: step.index,
      total: step.total,
      ...(step.note === undefined ? {} : { note: step.note }),
      ...(bytes === undefined ? {} : { bytes }),
      ...(from === undefined ? {} : { from }),
      to,
    };
    told(ports, run);
  };
  void ports
    .run({ signal: run.controller.signal, onStep })
    .then(
      () => undefined,
      (error: unknown) => ({ error }),
    )
    .then((ended) => finishRun(ports, shared, run, ended?.error));
  return run.progress;
};

/** What a start asks of the folder: refuses what has nothing to do or must wait, answers the status when there is nothing to do, else undefined. */
const judgeStart = (
  kind: 'install' | 'sync',
  disk: LlamaDisk,
  standing: boolean,
): LlamaEngine | undefined => {
  if (disk.pinned === undefined) {
    throw conflictRefusal('not-shipped', 'this app ships no llama.cpp build to download');
  }
  if (kind === 'install' && disk.present) {
    throw conflictRefusal('installed', 'llama-server is there already; update it instead');
  }
  if (kind === 'install') {
    return undefined;
  }
  if (!disk.present) {
    throw conflictRefusal('not-installed', 'there is no llama-server to update: download it first');
  }
  if (disk.build === undefined) {
    throw conflictRefusal(
      'own',
      'this llama-server is not read as a build the studio supplies; it is left as it is',
    );
  }
  return disk.build >= disk.pinned && !standing
    ? llamaEngineOf(true, disk.build, disk.pinned)
    : undefined;
};

/**
 * llama.cpp's procedures (`environment.install | sync | cancel` with `engine: 'llama'`): the state machine over the run the wiring
 * supplies. It owns no file and no process: it claims the slot before any await, refuses what must wait, publishes the steps and
 * remembers a failure (`failed`, with its typed reason and the call that retries) until the next attempt or a restart.
 */
export const makeManageLlamaEngine = (ports: LlamaEnginePorts): ManageLlamaEngine => {
  const shared: Shared = { active: undefined, failure: undefined, stopped: false, claiming: false };

  const status = async (): Promise<LlamaEngine> =>
    shared.active?.progress ?? settledOf(ports, shared);

  const begin = async (kind: 'install' | 'sync'): Promise<LlamaEngine> => {
    const disk = await ports.read();
    const nothingToDo = judgeStart(kind, disk, shared.failure !== undefined);
    if (nothingToDo !== undefined) {
      return nothingToDo;
    }
    const busy = ports.busy();
    if (busy !== undefined) {
      throw conflictRefusal('busy', busy);
    }
    return launchRun(ports, shared, disk.pinned ?? 0, disk.build);
  };

  const abort = async (): Promise<void> => {
    const run = shared.active;
    if (run !== undefined) {
      run.controller.abort();
      await run.done;
    }
  };

  return {
    status,
    start: async (kind) => {
      if (shared.stopped) {
        throw conflictRefusal('stopping', 'the studio is stopping');
      }
      if (shared.active !== undefined || shared.claiming) {
        throw conflictRefusal('running', 'llama.cpp is being downloaded or updated already');
      }
      shared.claiming = true; // taken before the first await: a second call finds it so
      try {
        return await begin(kind);
      } finally {
        shared.claiming = false;
      }
    },
    cancel: async () => {
      await abort();
      return status();
    },
    running: () => shared.active !== undefined,
    stop: async () => {
      shared.stopped = true;
      await abort();
    },
  };
};
