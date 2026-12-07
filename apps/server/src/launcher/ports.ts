import type { Health, ShutdownReason, StudioRecord } from '@onart/contracts';

export type { StudioRecord } from '@onart/contracts';

/** A started server process: its PID and how it ended, if it does. */
export interface SpawnedServer {
  readonly pid: number;
  /** Settles with the exit code when the process ends (or fails to start). */
  readonly exited: Promise<number | null>;
}

/** Starts the studio server as a hidden, detached process. */
export interface ServerSpawner {
  spawn(): Promise<SpawnedServer>;
  /** Where the server's stdout and stderr go (named in error messages). */
  readonly consoleLog: string;
}

/**
 * What answers on the studio port. `starting`: a 503 with the body `starting`, which our
 * server sends until its database is open (it is not proof the sender is ours: the launcher
 * checks the PID file's process too).
 */
export type Probe =
  | { readonly kind: 'ours'; readonly health: Health }
  | { readonly kind: 'starting' }
  | { readonly kind: 'foreign'; readonly status: number }
  | { readonly kind: 'none' };

/** Talks to the studio over HTTP: `/health` and `system.shutdown`. */
export interface StudioProbe {
  health(): Promise<Probe>;
  /**
   * Asks the server to stop (`force`: even while an anonymous session holding a frame lives; `reason`: why, when another copy of
   * Onart asks); resolves true when it accepted, false when it did not answer.
   * @throws {AppError} `CONFLICT` (`details.reason: 'anonymous'`) when it refused because a session holding a frame lives, or
   * (`'busy'`) because the studio works and the stop is another copy's.
   */
  shutdown(force: boolean, reason?: ShutdownReason): Promise<boolean>;
}

/** Reads and writes the launcher's PID file. */
export interface RecordStore {
  read(): Promise<StudioRecord | undefined>;
  write(record: StudioRecord): Promise<void>;
  remove(): Promise<void>;
  /** The file's path, for messages. */
  readonly file: string;
}

/**
 * The exclusive start lock `<data-dir>/run/start.lock`: the shell's autostart and
 * `onart up` can both find the studio down at the same moment; only the launcher that holds the lock
 * may spawn, the other waits, then finds the studio running.
 */
export interface StartLock {
  /**
   * Takes the lock when no live launcher holds it (a dead holder, or one older than the longest
   * start, is stale and replaced). Resolves the release function, or undefined while it is held.
   */
  tryAcquire(): Promise<(() => Promise<void>) | undefined>;
  /** The lock file's path, for messages. */
  readonly file: string;
}

/** Opens a URL in the user's default browser. */
export interface Browser {
  open(url: string): void;
}
