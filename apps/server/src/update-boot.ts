import { AppError, isHandedOver } from '@onart/contracts';
import {
  makeInstallerStore,
  makeUpdateRecord,
  markUpdateCopiesStale,
  restoreUpdateCopies,
  updatesFolderOf,
} from '@onart/infra';

import type { Clock } from '@onart/core';
import type { StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/** What {@link openAfterUpdate} is built from. */
export interface UpdateBootDeps {
  readonly dataDir: string;
  /** The version that runs now. */
  readonly version: string;
  readonly clock: Clock;
  readonly log: Logger;
  /** Opens the studio database (its migrations run in the open). */
  readonly open: () => StudioDatabase;
}

/** The database a start opened, and the update it was the first start of, if it was. */
export interface UpdateBoot {
  readonly database: StudioDatabase;
  /** Set when this start is the first of the version an update installed, and the database opened: the row says «updated». */
  readonly updated: { readonly from: string; readonly to: string } | undefined;
}

/** Whether `error` is a database that is newer than this build: not a failed migration, and the copies are no remedy. */
const isNewerDatabase = (error: unknown): boolean =>
  error instanceof AppError && error.details?.reason === 'database-newer';

/**
 * Opens the studio database, knowing whether this start is the first one after an update (the update record says `handed` for the
 * version that runs now; the app window may have claimed it, `claimed`, which reads the same).
 *
 * - An ordinary start opens and changes nothing.
 * - A first start whose database opens: the record becomes `started`, the update's copies are marked stale (the next update copies
 *   afresh) and every installer but the new one and the previous one is removed: nothing is removed before the new version has
 *   started once, so the way back stands until then.
 * - A first start whose migration fails: the database and the config are put back from the copies the update took (what failed is
 *   kept aside, never deleted), the record becomes `failed`, and the start ends with a `CONFLICT` `migration-failed` that the launcher
 *   reports by its own exit code, so the app's window offers the way back.
 * A database newer than this build keeps its own refusal.
 */
export const openAfterUpdate = async (deps: UpdateBootDeps): Promise<UpdateBoot> => {
  const record = makeUpdateRecord(deps.dataDir);
  const stored = await record.read();
  if (stored === undefined || !isHandedOver(stored) || stored.to !== deps.version) {
    return { database: deps.open(), updated: undefined };
  }
  let database: StudioDatabase;
  try {
    database = deps.open();
  } catch (error) {
    if (isNewerDatabase(error)) {
      throw error;
    }
    let restore: ReturnType<typeof restoreUpdateCopies> = {
      restored: false,
      failedDatabase: undefined,
    };
    try {
      restore = restoreUpdateCopies(deps.dataDir, stored.from, deps.clock);
    } catch (restoreError) {
      // the copies stay where they are: the page tells the user, and what failed to put back is in the log
      deps.log.error(
        { err: restoreError },
        'the copies taken before the update could not be put back',
      );
    }
    await record.settle('failed');
    deps.log.error(
      { err: error, restored: restore.restored },
      'the first start after an update could not migrate',
    );
    throw new AppError(
      'CONFLICT',
      `The first start of ${deps.version} could not migrate the database; the copies taken before the update were put back`,
      {
        details: {
          reason: 'migration-failed',
          from: stored.from,
          restored: restore.restored,
          ...(restore.failedDatabase === undefined
            ? {}
            : { failedDatabase: restore.failedDatabase }),
        },
        cause: error,
      },
    );
  }
  try {
    markUpdateCopiesStale(deps.dataDir, stored.from);
    await record.settle('started');
    await makeInstallerStore({ folder: updatesFolderOf(deps.dataDir) }).prune(
      stored.previous === null ? [stored.installer] : [stored.installer, stored.previous],
    );
  } catch (error) {
    // a copy not marked or an installer left behind costs room only: the next update copies afresh and its first start tidies
    deps.log.warn({ err: error }, 'the update’s leftovers could not be tidied');
  }
  return { database, updated: { from: stored.from, to: deps.version } };
};
