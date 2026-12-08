import type { FeedRelease } from '../domain/release.ts';
import type { UpdateRelease, UpdateWait } from '@onart/contracts';

/**
 * What the feed answers to «which release is the latest»: the release; `not-found` (the repository, or a release in it, is not there);
 * `unreachable` (no answer, the anonymous reader's limit, a server fault or a body the reader cannot read).
 */
export type FeedAnswer =
  | { readonly kind: 'release'; readonly release: FeedRelease }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'unreachable' };

/** What a check asks the feed. */
export interface FeedQuery {
  /** The public repository as `owner/name`. */
  readonly repo: string;
}

/**
 * Where the studio learns of a release: the latest one of a repository, or the one of a tag (the running version's own, whose
 * installer is kept for the way back). It sends nothing but its own request and never rejects.
 */
export interface ReleaseFeed {
  latest(query: FeedQuery): Promise<FeedAnswer>;
  byTag(query: FeedQuery & { readonly tag: string }): Promise<FeedAnswer>;
}

/** What keeps the studio from being stopped now: the act waits for each of these to end and cuts none. */
export interface UpdateWork {
  /** What holds work now; empty when the studio is at rest. */
  holds(): Promise<readonly UpdateWait[]>;
}

/**
 * The installer of a release in the data folder's updates folder. Both calls reject with an `AppError` whose `details.reason` is the
 * failure (`download-failed`, `no-room`, `hash-differs`, `hash-missing`), and leave nothing half-made behind.
 */
export interface UpdateInstallers {
  /**
   * Fetches the release's installer, checked against the SHA-256 the release states for it (none: `hash-missing`), writing it under its
   * own name only once it is whole; `report` hears
   * the bytes so far and the total. `kept` says the installer is the running version's, kept for the way back (its row in
   * «Завантаження» says so). Resolves with the installer's file name.
   */
  download(
    release: UpdateRelease,
    report: (received: number, total: number) => void,
    signal: AbortSignal,
    kept: boolean,
  ): Promise<string>;
  /** Checks the downloaded installer's SHA-256 against the one the release states; a file that differs is removed. */
  verify(release: UpdateRelease, signal: AbortSignal): Promise<void>;
}

/** The copies of what the new version could damage: the database and the config, taken whole under the database's own lock. */
export interface UpdateCopies {
  /** Copies both, named with `version` (the version that runs now); rejects with `details.reason` `copy-failed` or `no-room`. */
  take(version: string): Promise<void>;
}

/** What the act writes for the next start: the record the first start of the new version reads. */
export interface UpdateRecordKeeper {
  /**
   * The file name of the installer kept in the updates folder for the version `running` (the one the last update installed it with,
   * still there), or null when none is kept.
   */
  keptFor(running: string): Promise<string | null>;
  /**
   * The studio is about to be stopped for the installer `installer`: the first start of `to` is the one to judge. `previous` is the
   * installer of `from` kept as the way back, or null when none could be had.
   */
  handed(plan: {
    readonly from: string;
    readonly to: string;
    readonly installer: string;
    readonly previous: string | null;
  }): Promise<void>;
  /**
   * No hand-over happened (no app window stopped the studio): the record is withdrawn, so a later install of that version by hand is
   * never judged as this update's first start. An app window that has begun its stop has claimed the record: it stays, and the answer
   * is false (the stop is on its way and ends the act). True when withdrawn or when none is there.
   */
  withdraw(): Promise<boolean>;
}
