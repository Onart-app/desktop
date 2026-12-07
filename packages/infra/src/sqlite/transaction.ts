import { AppError } from '@onart/contracts';

import type { DatabaseSync } from 'node:sqlite';

/**
 * Runs `work` in ONE `BEGIN IMMEDIATE … COMMIT`; a throw rolls everything back. An `AppError` goes on as it is; with
 * a `failure` message any other error becomes an `INTERNAL` one that says nothing was changed, without it the
 * error goes on untouched.
 */
export const inTransaction = <T>(db: DatabaseSync, work: () => T, failure?: string): T => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) {
      db.exec('ROLLBACK'); // SQLite has rolled back by itself on a full disk or an I/O error
    }
    if (failure === undefined || error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      'INTERNAL',
      `${failure}; nothing was changed: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
};
