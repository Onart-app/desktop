import { setTimeout as delay } from 'node:timers/promises';

import { AppError } from '@onart/contracts';
import { z } from 'zod';

import type { SessionTraces } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

/** How many times a busy checkpoint is tried before the purge reports it: about a second in all, inside the stop's grace. */
const CHECKPOINT_ATTEMPTS = 10;
/** The pause between two tries of a busy checkpoint: a reader of another connection ends its read meanwhile. */
const CHECKPOINT_RETRY_MS = 100;

const CheckpointRowSchema = z.object({
  busy: z.number(),
  log: z.number(),
  checkpointed: z.number(),
});
const TimeoutRowSchema = z.object({ timeout: z.number() });

/**
 * One checkpoint try that answers at once: the connection's busy timeout (5 s, for writes) is set to 0 around it, so the
 * retries below hold the bound, not SQLite's busy handler. Synchronous: nothing else runs on the connection meanwhile.
 */
const checkpointOnce = (db: DatabaseSync): boolean => {
  const { timeout } = TimeoutRowSchema.parse(db.prepare('PRAGMA busy_timeout').get());
  db.exec('PRAGMA busy_timeout = 0');
  try {
    return (
      CheckpointRowSchema.parse(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()).busy === 0
    );
  } finally {
    db.exec(`PRAGMA busy_timeout = ${String(timeout)}`);
  }
};

/** What `makeSqliteSessionTraces` may be told besides the database (tests shorten the pause). */
export interface SessionTracesOptions {
  retryMs?: number;
}

/**
 * core's `SessionTraces` over the studio database: the session's stored events by `workspace_id`, and the
 * write-ahead log folded and truncated with `wal_checkpoint(TRUNCATE)`. With `secure_delete` on (set where the database
 * opens) a deleted row is overwritten in the database file; the checkpoint leaves no copy of it in the log.
 */
export const makeSqliteSessionTraces = (
  db: DatabaseSync,
  { retryMs = CHECKPOINT_RETRY_MS }: SessionTracesOptions = {},
): SessionTraces => {
  const forget = db.prepare('DELETE FROM events WHERE workspace_id = ?');
  return {
    forgetEvents: (workspaceId) => Number(forget.run(workspaceId).changes),
    checkpoint: async () => {
      for (let attempt = 1; attempt <= CHECKPOINT_ATTEMPTS; attempt += 1) {
        if (checkpointOnce(db)) {
          return;
        }
        if (attempt < CHECKPOINT_ATTEMPTS) {
          await delay(retryMs);
        }
      }
      throw new AppError(
        'INTERNAL',
        `The write-ahead log stayed busy through ${String(CHECKPOINT_ATTEMPTS)} checkpoints`,
        { details: { attempts: CHECKPOINT_ATTEMPTS } },
      );
    },
  };
};
