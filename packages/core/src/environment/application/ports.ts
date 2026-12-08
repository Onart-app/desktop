import type {
  InstalledEnvironment,
  InstallProgress,
  ShippedEnvironment,
} from '../domain/environment-status.ts';
import type { TorchBuild } from '@onart/contracts';

/** What one run of the installer gets. */
export interface InstallRun {
  /** Aborted by `cancel` and by the studio's shutdown: the installer stops its own child and rejects. */
  readonly signal: AbortSignal;
  /** Receives the installer's progress events. */
  readonly onStep: (event: InstallProgress) => void;
  /** `install` puts the first engine in place; `sync` brings an installed one to what the app pins. */
  readonly kind: 'install' | 'sync';
  /**
   * True for a sync of an engine whose ComfyUI, packages or a recorded pack moved: the pinned engine is built beside the one in
   * use and handed back as an outcome. Any other sync (a retry after a failed reload, a pinned pack the engine only lacks) works
   * on the one in use in place.
   */
  readonly aside: boolean;
}

/** What became of an engine build sent to the trash: in the Recycle Bin, or left where it stood (the bin cannot hold it, or refused it). */
export type BuildTrashed = 'recycled' | 'kept';

/**
 * Sends a whole engine build folder to the drive's Recycle Bin, never deleting it outright: a folder the bin cannot hold, or that it
 * refuses, stays where it is (answered `kept`). Never rejects.
 */
export type BuildTrash = (folder: string) => Promise<BuildTrashed>;

/**
 * What a run that built its engine beside the one in use hands back: the act that puts it in use. Core calls it once the build
 * passed its checks and the engine slot is quiet, and before the slot is put back; a throw leaves the old engine in use.
 */
export interface InstallOutcome {
  readonly adopt: () => Promise<void>;
}

/**
 * What the environment procedures stand on. `apps/server` implements them over infra's
 * `installEngine`, the install record, the engine supervisor and the scheduler.
 */
export interface EnvironmentPorts {
  /** The install record (`install.json`), or undefined when there is none or it is not understood. */
  readInstalled(): Promise<InstalledEnvironment | undefined>;
  /** What the app pins for `build`: the ComfyUI commit, the lock's sha256 (LF) and the node packs; undefined when it ships none. */
  shipped(build: TorchBuild): Promise<ShippedEnvironment | undefined>;
  /**
   * Runs the installer: an install in place, a sync as a build beside the engine in use (the outcome then carries the
   * switch). Rejects with an `AppError`: `INVALID_INPUT` and `CONFLICT` before it changes anything, `CANCELLED` after an abort,
   * `ENGINE_FAILED` when a command fails, `ENGINE_SUPPLY` when the sources could not be fetched or are not the pinned ones.
   */
  install(run: InstallRun): Promise<InstallOutcome | undefined>;
  /**
   * Why an install must not start now (the engine runs, or a job runs or waits), as a human
   * line; undefined when it may.
   */
  busy(): string | undefined;
  /**
   * The engine slot: `suspend` takes the engine out of use before the first change, so no job
   * starts it mid-install; `resume` puts back what the install record says (the new engine
   * after a good run, the "not installed" stand-in after a cancelled or failed one).
   */
  suspend(): Promise<void>;
  resume(): Promise<void>;
}
