import { AppError, UPDATE_ACT_IDLE, UPDATE_FAILURES } from '@onart/contracts';

import type { Timers } from '../../system/index.ts';
import { releaseOf } from '../domain/newer-release.ts';

import type {
  ReleaseFeed,
  UpdateCopies,
  UpdateInstallers,
  UpdateRecordKeeper,
  UpdateWork,
} from './ports.ts';
import type { UpdateAct, UpdateFailure, UpdateRelease, UpdateStage } from '@onart/contracts';

/** How long the act waits before it asks again what holds the studio's work. */
export const UPDATE_WAIT_RECHECK_MS = 1000;

/**
 * How long a studio handed over for the installer is given to be stopped by the app window. The window's own stop may take as long as
 * the launcher's whole `down`; a studio that still runs after this has no window to take it over (a studio run by hand, an agent's).
 */
export const UPDATE_HAND_OVER_PATIENCE_MS = 180_000;

/** What {@link makeUpdateAct} needs. */
export interface UpdateActDeps {
  /** The newer release the last check found, or null. */
  readonly release: () => UpdateRelease | null;
  /** The running version. */
  readonly running: string;
  /** Where the running version's own release is read, for the installer kept as the way back. */
  readonly feed: ReleaseFeed;
  /** The repository now (the setting is live). */
  readonly repo: () => string;
  readonly work: UpdateWork;
  readonly installers: UpdateInstallers;
  readonly copies: UpdateCopies;
  readonly record: UpdateRecordKeeper;
  readonly timers: Timers;
  /** Told after each change of the act's state; the server publishes the status. It must not throw. */
  readonly changed: () => void;
  /** Set when this process started on the new version after an update: the state then reads «updated» until an act begins. */
  readonly started?: { readonly from: string; readonly to: string } | undefined;
}

/** The act that installs the newer version. */
export interface UpdateActUse {
  /** The state as it stands. */
  state(): UpdateAct;
  /**
   * Begins the act and answers the state at once; the act goes on in the background and tells each change.
   * @throws {AppError} `NOT_FOUND` when no newer release is known; `CONFLICT` (`running`) while an act runs.
   */
  apply(): Promise<UpdateAct>;
  /** Ends the act while it waits, downloads, verifies or copies (nothing has changed then); one that handed the studio over goes on. */
  cancel(): UpdateAct;
  /** Ends the act's run and waits for it: the studio is closing. */
  stop(): Promise<void>;
  /**
   * Tells how far the engine the new version pins is built (`step`), or that it is not built now (`null`). Only the first start after
   * an update has the step: it reads `engine` in place of `updated` and goes back to `updated` at the end. A run of the act, a failure
   * or a cancel owns the state: the engine's news changes none of them.
   */
  engine(step: { readonly index: number; readonly total: number } | null): void;
}

/** The failure a port reported by its `details.reason`, else the one that belongs to the stage it failed in. */
const failureOf = (error: unknown, stage: UpdateStage | null): UpdateFailure => {
  const reason = error instanceof AppError ? error.details?.reason : undefined;
  const named = UPDATE_FAILURES.find((one) => one === reason);
  if (named !== undefined) {
    return named;
  }
  switch (stage) {
    case 'copying':
      return 'copy-failed';
    case 'stopping':
      return 'no-shell';
    default:
      return 'download-failed';
  }
};

/** Resolves after `ms`, or at once when `signal` aborts. */
const pause = (timers: Timers, ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const cancel = timers.after(ms, resolve);
    signal.addEventListener(
      'abort',
      () => {
        cancel();
        resolve();
      },
      { once: true },
    );
  });

/** What one run of the act is told and tells. */
interface Run {
  readonly deps: UpdateActDeps;
  readonly signal: AbortSignal;
  /** Moves the act's state. */
  readonly set: (next: UpdateAct) => void;
  /** Tells that the studio was handed over (the act can no longer be cancelled). */
  readonly handedOver: () => void;
}

/** Waits until nothing holds the studio's work, saying what does while it waits. */
const quiet = async ({ deps, signal, set }: Run): Promise<void> => {
  while (!signal.aborted) {
    const holds = await deps.work.holds();
    if (holds.length === 0) {
      return;
    }
    set({ state: 'waiting', holds: [...holds] });
    await pause(deps.timers, UPDATE_WAIT_RECHECK_MS, signal);
  }
};

/**
 * Fetches an installer, telling each whole percent as `state` (the new version's is `downloading`, the running version's kept for the
 * way back is `keeping`): an installer is hundreds of megabytes, and the bus must not carry every chunk.
 */
const download = (
  run: Run,
  release: UpdateRelease,
  state: 'downloading' | 'keeping',
): Promise<string> => {
  let told = 0;
  return run.deps.installers.download(
    release,
    (received, total) => {
      const percent = total > 0 ? Math.floor((received * 100) / total) : 0;
      if (!run.signal.aborted && percent !== told) {
        told = percent;
        run.set(
          state === 'keeping'
            ? { state: 'keeping', received, total }
            : { state: 'downloading', received, total },
        );
      }
    },
    run.signal,
    state === 'keeping',
  );
};

/**
 * The way back: the installer of the version that runs now stays in the updates folder. The one the update that installed this version
 * kept is used; else it is fetched from that version's own release in the same repository and checked. When that
 * cannot be done (no such release, no checksum stated, a failed fetch, a hash that differs) the act goes on with none, and the page of a
 * failed first start says so. Only an abort ends it.
 */
const keepPrevious = async (run: Run): Promise<string | null> => {
  const { deps, signal, set } = run;
  try {
    const kept = await deps.record.keptFor(deps.running);
    if (kept !== null) {
      return kept;
    }
    const answer = await deps.feed.byTag({ repo: deps.repo(), tag: `v${deps.running}` });
    const own = answer.kind === 'release' ? releaseOf(answer.release) : undefined;
    if (own === undefined) {
      return null;
    }
    set({ state: 'keeping', received: 0, total: own.installer.bytes });
    const name = await download(run, own, 'keeping');
    await deps.installers.verify(own, signal);
    return name;
  } catch {
    signal.throwIfAborted(); // an abort is the act's own end, not a way back that could not be kept
    return null;
  }
};

/**
 * The act, step by step. `stage` is told before each step so a failure names it. Work that arrives while the copy is taken sends the
 * act back to waiting and the copy is taken afresh: the stop would cut it.
 */
const go = async (
  run: Run,
  release: UpdateRelease,
  stage: (next: UpdateStage) => void,
): Promise<void> => {
  const { deps, signal, set } = run;
  await quiet(run);
  signal.throwIfAborted();
  stage('downloading');
  set({ state: 'downloading', received: 0, total: release.installer.bytes });
  const installer = await download(run, release, 'downloading');
  stage('verifying');
  set({ state: 'verifying' });
  await deps.installers.verify(release, signal);
  const previous = await keepPrevious(run);
  do {
    await quiet(run);
    signal.throwIfAborted();
    stage('copying');
    set({ state: 'copying' });
    await deps.copies.take(deps.running);
    signal.throwIfAborted();
  } while ((await deps.work.holds()).length > 0);
  signal.throwIfAborted();
  stage('stopping');
  // no cancel from here on: one that came while the record is written would leave it naming an installer the act then never hands over
  run.handedOver();
  await deps.record.handed({ from: deps.running, to: release.version, installer, previous });
  set({ state: 'stopping', installer });
  await pause(deps.timers, UPDATE_HAND_OVER_PATIENCE_MS, signal);
  signal.throwIfAborted();
  // an abort is the studio closing for the installer: only a patience that ran out withdraws the record, and never one the app window
  // has claimed (its stop has begun and may be long: the act waits on, and the process's exit ends it)
  while (!(await deps.record.withdraw())) {
    await pause(deps.timers, UPDATE_HAND_OVER_PATIENCE_MS, signal);
    signal.throwIfAborted();
  }
  throw new AppError('INTERNAL', 'no app window stopped the studio for the installer', {
    details: { reason: 'no-shell' },
  });
};

/** The release an apply installs; it refuses while a run is under way and when no newer version is known. */
const releaseToApply = (deps: UpdateActDeps, running: boolean): UpdateRelease => {
  if (running) {
    throw new AppError('CONFLICT', 'an update is already under way', {
      details: { reason: 'running' },
    });
  }
  const release = deps.release();
  if (release === null) {
    throw new AppError('NOT_FOUND', 'no newer version is known: check for one first', {
      details: { reason: 'no-release' },
    });
  }
  return release;
};

/**
 * The state after the engine's news on the first start of a new version: `engine` with the step while it builds, `updated` once it does
 * not; any other state (a failure, a cancel) is left as it is. The same state object comes back when nothing changes.
 */
const engineStateOf = (
  state: UpdateAct,
  started: { readonly from: string; readonly to: string },
  step: { readonly index: number; readonly total: number } | null,
): UpdateAct => {
  if (step === null) {
    return state.state === 'engine' ? { state: 'updated', ...started } : state;
  }
  if (state.state !== 'updated' && state.state !== 'engine') return state;
  const same = state.state === 'engine' && state.index === step.index && state.total === step.total;
  return same ? state : { state: 'engine', to: started.to, ...step };
};

/**
 * Builds the act behind «Оновити»: it waits until nothing holds the studio's work (it cuts none), downloads the installer, checks its
 * hash, keeps the running version's installer as the way back, copies the database and the config, writes the record and hands the
 * studio over for the stop. Every failure before the stop is
 * a state that names the step and changes nothing; a cancel ends the run at once. After the hand-over the process is stopped by the app
 * window; a studio nobody stops says so. The new version's first start tells the act how the engine it pins is built, which the act
 * shows as its last step.
 */
export const makeUpdateAct = (deps: UpdateActDeps): UpdateActUse => {
  let state: UpdateAct =
    deps.started === undefined
      ? UPDATE_ACT_IDLE
      : { state: 'updated', from: deps.started.from, to: deps.started.to };
  let run: { readonly abort: AbortController; readonly done: Promise<void> } | undefined;
  let handedOver = false;

  const set = (next: UpdateAct): void => {
    state = next;
    deps.changed();
  };

  const start = (release: UpdateRelease): Promise<UpdateAct> => {
    const abort = new AbortController();
    let stage: UpdateStage | null = null;
    handedOver = false;
    set({ state: 'waiting', holds: [] });
    const done = go(
      {
        deps,
        signal: abort.signal,
        // a cancelled run whose port answers late tells nothing: the state is the next run's, or idle
        set: (next) => {
          if (!abort.signal.aborted) set(next);
        },
        handedOver: () => {
          handedOver = true;
        },
      },
      release,
      (next) => {
        stage = next;
      },
    )
      .catch((error: unknown) => {
        if (abort.signal.aborted) {
          return;
        }
        // a download stopped from its own row («Завантаження») ends the act as its cancel does
        if (error instanceof AppError && error.code === 'CANCELLED' && !handedOver) {
          if (run?.abort === abort) run = undefined;
          set(UPDATE_ACT_IDLE);
          return;
        }
        set({ state: 'failed', stage, reason: failureOf(error, stage) });
      })
      .finally(() => {
        // a cancelled run ends after the next one began: it clears only itself, or a third act could run beside the second
        if (run?.abort === abort) run = undefined;
      });
    run = { abort, done };
    return Promise.resolve(state);
  };

  return {
    state: () => state,
    apply: () => Promise.try(() => start(releaseToApply(deps, run !== undefined))),
    cancel: () => {
      if (run !== undefined && !handedOver) {
        run.abort.abort();
        run = undefined;
        set(UPDATE_ACT_IDLE);
      }
      return state;
    },
    stop: async () => {
      run?.abort.abort();
      await run?.done;
    },
    engine: (step) => {
      if (run === undefined && deps.started !== undefined) {
        const next = engineStateOf(state, deps.started, step);
        if (next !== state) set(next);
      }
    },
  };
};
