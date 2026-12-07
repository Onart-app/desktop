import { MEMORY_DATABASE, openStudioDatabase } from './open-database.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock, SessionDatabase } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

/** The open session database and what was built over it. */
export interface OpenSession<Built> {
  readonly database: StudioDatabase;
  readonly built: Built;
}

/** core's `SessionDatabase` (`isOpen`, `open`, `close`), and a look at what it holds while it is open. */
export interface SessionSlot<Built> extends SessionDatabase {
  /** The open database and what `build` made over it; `undefined` while the session has none. */
  current(): OpenSession<Built> | undefined;
}

/** What {@link makeSessionSlot} needs. */
export interface SessionSlotOptions<Built> {
  /** Stamps `schema_version.applied_at` of the new database. */
  clock: Clock;
  /** The layout's migrations folder: the session database has the same schema as `studio.db`. */
  migrationsDir?: string | undefined;
  /** Makes the stores over a database each time it opens (a statement belongs to the handle that prepared it). */
  build: (db: DatabaseSync) => Built;
}

/**
 * The anonymous session's database: `open` makes an empty SQLite database in the server's memory with the
 * studio's migrations, `close` drops it with everything in it, so a session leaves no row anywhere. The migrations seed
 * their rows here too («Основний», the built-in presets, the LLM origins): the stores that route to it use its anonymous
 * workspace and what hangs from it, and read everything else from `studio.db`.
 */
export const makeSessionSlot = <Built>({
  clock,
  migrationsDir,
  build,
}: SessionSlotOptions<Built>): SessionSlot<Built> => {
  let open: OpenSession<Built> | undefined;
  return {
    get isOpen() {
      return open !== undefined;
    },
    open: () => {
      if (open !== undefined) {
        return;
      }
      const database = openStudioDatabase({
        file: MEMORY_DATABASE,
        clock,
        ...(migrationsDir === undefined ? {} : { migrationsDir }),
      });
      try {
        open = { database, built: build(database.db) };
      } catch (error) {
        database.close();
        throw error;
      }
    },
    close: () => {
      const closing = open;
      open = undefined;
      closing?.database.close();
    },
    current: () => open,
  };
};
