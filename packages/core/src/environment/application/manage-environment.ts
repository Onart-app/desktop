import {
  AppError,
  DEFAULT_TORCH_BUILD,
  installFailureKindOf,
  installWayOf,
} from '@onart/contracts';

import {
  buildsAside,
  diskStatus,
  installingFrom,
  shouldPublish,
  STARTING,
} from '../domain/environment-status.ts';
import { conflictRefusal, failureText, newRunSlot } from '../../system/index.ts';

import type { EventBus } from '../../events/index.ts';
import type { Clock, RunSlot } from '../../system/index.ts';
import type { InstallingStatus, InstallProgress } from '../domain/environment-status.ts';
import type { EnvironmentPorts } from './ports.ts';
import type { EnvironmentStatus, InstallFailure, InstallFailureKind } from '@onart/contracts';

/** What is still owed after a {@link ManageEnvironment.follow}: `waiting` for the studio to be quiet, or `done`. */
export type FollowOutcome = 'waiting' | 'done';

/** The environment procedures of the API (`environment.status | install | sync | cancel`). */
export interface ManageEnvironment {
  /** Where the environment stands now; reads the install record unless a run is going. */
  status(): Promise<EnvironmentStatus>;
  /**
   * Starts the first install and answers `installing` once the installer's checks passed; the
   * steps go on in the background and every change of state reaches the event stream.
   * @throws AppError `CONFLICT` (a run is going, it is installed already, the engine runs or a
   * job waits), `INVALID_INPUT` (git or uv missing, a refused place, low space)
   */
  install(): Promise<EnvironmentStatus>;
  /**
   * The same for a changed lock; when nothing differs it answers the status and does nothing.
   * @throws AppError `CONFLICT` (a run is going, nothing is installed, the engine runs or a job
   * waits), `INVALID_INPUT` as {@link ManageEnvironment.install}
   */
  sync(): Promise<EnvironmentStatus>;
  /**
   * Brings an installed engine that is behind the app's pin up to it with no press: starts the sync when the state is `needs-sync`,
   * nothing is busy (no job, no helper call, no live engine) and no run failed since the studio started. `waiting`: held back
   * by work, ask again when the studio goes quiet; `done`: nothing more is owed (it started, there is nothing to do, or it
   * failed, which the status shows as `failed` until a press). Never installs a first engine and never stops a live one.
   */
  follow(): Promise<FollowOutcome>;
  /** Aborts a run and answers the status once it ended (a cancelled install reads "not installed"); idle: just the status. */
  cancel(): Promise<EnvironmentStatus>;
  /** Studio shutdown: aborts a run, waits for its end and publishes nothing more. */
  stop(): Promise<void>;
}

/** What {@link makeManageEnvironment} stands on. */
export interface ManageEnvironmentDeps extends EnvironmentPorts {
  readonly bus: EventBus;
  /** Throttles the notes of a step. */
  readonly clock: Clock;
  /** Called with the error of a run that failed after it was accepted, and of a reload that failed (logging). */
  readonly onFailure?: (error: unknown) => void;
}

type Kind = 'install' | 'sync';

/** One install or sync from its claim to its end. */
interface Run extends RunSlot {
  progress: InstallingStatus;
  /** True once the installer's checks passed: from then on its state is published. */
  accepted: boolean;
  published: { status: InstallingStatus; at: number } | undefined;
  /** The state on disk when the run was claimed: what a sync started from. */
  before: EnvironmentStatus | undefined;
  /** Whether a sync of that state builds the engine beside the one in use (see {@link buildsAside}). */
  aside: boolean;
  readonly kind: Kind;
}

/** The last failed run: why, and the step it died in (none for a reload that failed after a good run). */
type Failed = Omit<
  Extract<EnvironmentStatus, { state: 'failed' }>,
  'state' | 'home' | 'version' | 'retry'
>;

/** What the procedures share: the run going, the last failure, and whether the studio is stopping. */
interface Shared {
  active: Run | undefined;
  failure: Failed | undefined;
  stopped: boolean;
}

const messageOf = (error: unknown): string => failureText(error, 'the install failed');

const asError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(messageOf(error));

/** A typed failure with the way out that belongs to its kind. */
const failureOf = (kind: InstallFailureKind): InstallFailure => ({ kind, way: installWayOf(kind) });

/** The cause an error names in its `details.why`, else `other`. */
const causeOf = (error: unknown): InstallFailure =>
  failureOf(
    (error instanceof AppError ? installFailureKindOf(error.details) : undefined) ?? 'other',
  );

const newRun = (kind: Kind): Run => ({
  ...newRunSlot(),
  kind,
  before: undefined,
  aside: false,
  progress: STARTING,
  accepted: false,
  published: undefined,
});

/**
 * The status that ends a sync names what it moved: from the ComfyUI version the engine ran when the run began to the one it
 * runs now. Any other end (an install, a failure, a state that is not `installed`) is the status as it stands.
 */
const withUpdated = (
  before: EnvironmentStatus | undefined,
  settled: EnvironmentStatus,
): EnvironmentStatus =>
  before?.state === 'needs-sync' && before.which !== undefined && settled.state === 'installed'
    ? { ...settled, updated: { which: before.which, from: before.version, to: settled.version } }
    : settled;

/**
 * What the state of the disk lets `kind` do: refuse it, answer at once, or go on (undefined). A sync of an installed
 * environment has nothing to do unless `failed` (a run died after the disk was settled): then it runs, and its end
 * puts the engine slot back again.
 */
const gate = (
  kind: Kind,
  current: EnvironmentStatus,
  failed: boolean,
): EnvironmentStatus | undefined => {
  if (kind === 'install' && (current.state === 'installed' || current.state === 'needs-sync')) {
    throw conflictRefusal(
      'installed',
      current.state === 'installed'
        ? 'the environment is installed already'
        : 'the environment is installed; what the app pins moved: sync it',
    );
  }
  if (kind === 'sync' && current.state === 'not-installed') {
    throw conflictRefusal(
      'not-installed',
      'nothing is installed to sync: install the environment first',
    );
  }
  return kind === 'sync' && current.state === 'installed' && !failed ? current : undefined;
};

/**
 * Reads the state: the run going, else the last failure (whatever stands on disk, with the version when the install
 * record still does), else the install record.
 */
const makeReader = (deps: ManageEnvironmentDeps, shared: Shared) => {
  /** The state on disk, and whether what it lacks needs a build beside the engine in use. */
  const inspect = async (): Promise<{ status: EnvironmentStatus; aside: boolean }> => {
    const installed = await deps.readInstalled();
    const shipped = await deps.shipped(installed?.build ?? DEFAULT_TORCH_BUILD);
    return {
      status: diskStatus(installed, shipped),
      aside: installed !== undefined && shipped !== undefined && buildsAside(installed, shipped),
    };
  };
  const onDisk = async (): Promise<EnvironmentStatus> => (await inspect()).status;
  const settled = async (): Promise<EnvironmentStatus> => {
    const current = await onDisk();
    if (shared.failure === undefined) {
      return current;
    }
    const standing =
      current.state === 'installed' || current.state === 'needs-sync'
        ? { version: current.version, retry: 'sync' as const }
        : { retry: 'install' as const };
    return { state: 'failed', ...standing, ...shared.failure };
  };
  const status = async (): Promise<EnvironmentStatus> =>
    shared.active === undefined ? settled() : shared.active.progress;
  return { inspect, onDisk, settled, status };
};

/** Puts a run's progress on the event stream, throttled, and only once its checks passed. */
const makePublisher = (deps: ManageEnvironmentDeps) => {
  const publish = (data: EnvironmentStatus): void => {
    deps.bus.publish({ type: 'environment.status', data });
  };
  const progress = (run: Run): void => {
    const now = deps.clock.now().getTime();
    if (run.accepted && shouldPublish(run.published, run.progress, now)) {
      run.published = { status: run.progress, at: now };
      publish(run.progress);
    }
  };
  const step = (run: Run, event: InstallProgress): void => {
    if (event.state === 'running') {
      run.progress = installingFrom(event, run.progress);
      progress(run);
    }
  };
  return { publish, progress, step };
};

/** How a run begins and ends: the installer call, the engine slot put back, the final state published. */
const makeRunner = (
  deps: ManageEnvironmentDeps,
  shared: Shared,
  reader: ReturnType<typeof makeReader>,
  out: ReturnType<typeof makePublisher>,
) => {
  /** Ends a run: the slot is free, `done` resolves. */
  const end = (run: Run): void => {
    if (shared.active === run) {
      shared.active = undefined;
    }
    run.release();
  };

  /** Puts the engine slot back (not while the studio stops); a failure is the reason the run reads `failed`. */
  const resume = async (): Promise<string | undefined> => {
    if (shared.stopped) {
      return undefined;
    }
    try {
      await deps.resume();
      return undefined;
    } catch (error) {
      deps.onFailure?.(error);
      return `the engine could not be loaded after the install: ${messageOf(error)}`;
    }
  };

  /** After the checks passed: the run ended, with `error` unless it succeeded. */
  const finish = async (run: Run, error: unknown): Promise<void> => {
    if (shared.stopped) {
      end(run);
      return;
    }
    const cancelled =
      run.controller.signal.aborted || (error instanceof AppError && error.code === 'CANCELLED');
    const failed = error !== undefined && !cancelled;
    if (failed) {
      deps.onFailure?.(error);
    }
    const resumeProblem = await resume();
    shared.failure = failed
      ? { reason: messageOf(error), step: run.progress.step, failure: causeOf(error) }
      : resumeProblem === undefined
        ? undefined
        : { reason: resumeProblem, failure: failureOf('engine-load') };
    const settled = await reader.settled();
    const final = failed || cancelled ? settled : withUpdated(run.before, settled);
    end(run);
    out.publish(final);
  };

  /** Runs the installer; returns when its checks passed (the run goes on) and throws when it ended first with an error. */
  const launch = async (run: Run): Promise<void> => {
    let accept!: () => void;
    const accepted = new Promise<{ kind: 'accepted' }>((resolve) => {
      accept = () => {
        resolve({ kind: 'accepted' });
      };
    });
    const ended = deps
      .install({
        kind: run.kind,
        aside: run.kind === 'sync' && run.aside,
        signal: run.controller.signal,
        onStep: (event) => {
          out.step(run, event);
          if (event.step === 'preflight' && event.state === 'done') {
            // The checks passed: nothing was refused, so the run is real from here on.
            run.accepted = true;
            out.progress(run);
            accept();
          }
        },
      })
      // a build made beside the engine in use is put in use here, before the slot is put back
      .then((outcome) => outcome?.adopt())
      .then(
        () => ({ kind: 'ended' as const, error: undefined }),
        (error: unknown) => ({ kind: 'ended' as const, error }),
      );
    const first = await Promise.race([accepted, ended]);
    if (first.kind === 'ended' && first.error !== undefined) {
      // Refused before it changed anything: the caller gets the error, no event is published.
      throw asError(first.error);
    }
    void ended.then(({ error }) => finish(run, error));
  };

  return { end, resume, launch };
};

/** What {@link makeFollow} reads and acts through: the run's shared state, the reader, the publisher and the sync a press starts. */
interface FollowParts {
  readonly deps: ManageEnvironmentDeps;
  readonly shared: Shared;
  readonly reader: ReturnType<typeof makeReader>;
  readonly out: ReturnType<typeof makePublisher>;
  readonly sync: () => Promise<EnvironmentStatus>;
}

/** The follow of the app's pin ({@link ManageEnvironment.follow}): the sync of a press, started by the studio when it is quiet. */
const makeFollow =
  ({ deps, shared, reader, out, sync }: FollowParts) =>
  async (): Promise<FollowOutcome> => {
    // a failure of this run of the studio (a follow's or a press's) is retried by a press only; a run going is its own owner
    if (shared.stopped || shared.failure !== undefined || shared.active !== undefined) {
      return 'done';
    }
    if ((await reader.onDisk()).state !== 'needs-sync') {
      return 'done'; // not installed is never installed by itself; current has nothing to do
    }
    if (deps.busy() !== undefined) {
      return 'waiting';
    }
    try {
      await sync();
      return 'done';
    } catch (error) {
      if (error instanceof AppError && error.code === 'CONFLICT') {
        return 'waiting'; // work came between the check and the claim
      }
      // refused before it changed anything (git missing, low space): the row reads failed, and nothing tries again by itself
      deps.onFailure?.(error);
      shared.failure = { reason: messageOf(error), failure: causeOf(error) };
      out.publish(await reader.settled());
      return 'done';
    }
  };

/**
 * The engine environment's procedures. One run at a time; the first install
 * and a sync are the same installer call. A run is refused while the engine runs or a job waits
 * (`busy`), then the engine slot is suspended so no job starts it mid-install, and put back
 * from the install record when the run ends — the new engine after a good run, the
 * "not installed" stand-in after a cancelled or failed one (an interrupted run leaves no record).
 * A run that failed after its checks passed reads `failed` until the next attempt or a restart.
 */
export const makeManageEnvironment = (deps: ManageEnvironmentDeps): ManageEnvironment => {
  const shared: Shared = { active: undefined, failure: undefined, stopped: false };
  const reader = makeReader(deps, shared);
  const out = makePublisher(deps);
  const { end, resume, launch } = makeRunner(deps, shared, reader, out);

  const start = async (kind: Kind): Promise<EnvironmentStatus> => {
    if (shared.stopped) {
      throw conflictRefusal('stopping', 'the studio is stopping');
    }
    if (shared.active !== undefined) {
      throw conflictRefusal('running', 'an install or sync is running already');
    }
    // Claim the slot before any await: a second call must find it taken.
    const run = newRun(kind);
    shared.active = run;
    let suspended = false;
    try {
      const found = await reader.inspect();
      run.before = found.status;
      run.aside = found.aside;
      const nothingToDo = gate(kind, run.before, shared.failure !== undefined);
      if (nothingToDo !== undefined) {
        end(run);
        return nothingToDo;
      }
      const busy = deps.busy();
      if (busy !== undefined) {
        throw conflictRefusal('busy', busy);
      }
      await deps.suspend();
      suspended = true;
      shared.failure = undefined;
      await launch(run);
      return run.progress;
    } catch (error) {
      if (suspended) {
        await resume();
      }
      end(run);
      throw error;
    }
  };

  const follow = makeFollow({ deps, shared, reader, out, sync: () => start('sync') });

  const abort = async (): Promise<void> => {
    const run = shared.active;
    if (run !== undefined) {
      run.controller.abort();
      await run.done;
    }
  };

  return {
    status: reader.status,
    install: () => start('install'),
    sync: () => start('sync'),
    follow,
    cancel: async () => {
      await abort();
      return reader.status();
    },
    stop: async () => {
      shared.stopped = true;
      await abort();
    },
  };
};
